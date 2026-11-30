// Cloud wearable accounts (DECISIONS D18): connect through OAuth (Withings)
// or an aggregator widget (Terra), receive webhooks, poll as a fallback,
// and ingest readings through the vitals service (validation, de-dup by
// externalId and alerting live there, not here).
//
// Rules: tokens never leave this module and are never logged; logs carry
// connection ids, provider names and counts only.
const crypto = require("node:crypto");
const mongoose = require("mongoose");

const { WearableConnection, OAuthState } = require("./wearable.model");
const { ADAPTERS, bySlug, byId } = require("./providers");
const { ProviderError } = require("./providers/common");
const Patient = require("../patients/patient.model");
const { ingestForPatient } = require("../vitals/vital.service");
const { appUrl } = require("../../services/email");
const { logger } = require("../../utils/logger");

const STATE_TTL_MS = 10 * 60 * 1000;
const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
const SYNC_LOCK_MS = 5 * 60 * 1000;
const INITIAL_SYNC_DAYS = Number(process.env.WEARABLE_INITIAL_SYNC_DAYS) || 30;
const POLL_AFTER_MS = (Number(process.env.WITHINGS_POLL_HOURS) || 6) * 3600 * 1000;

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const sha256 = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");
const randomToken = () => crypto.randomBytes(32).toString("base64url");

const publicApiUrl = () => (process.env.PUBLIC_API_URL || "").trim().replace(/\/$/, "");

// Terra needs our public URL for its redirect back; Withings only for
// webhooks (polling works without).
const isAvailable = (adapter) =>
    Boolean(adapter?.isConfigured()) && (adapter.kind !== "widget" || Boolean(publicApiUrl()));

const requireAdapter = (slug) => {
    const adapter = bySlug(slug);
    if (!adapter) throw httpError("Unknown wearable provider", 404);
    if (!isAvailable(adapter)) throw httpError("This wearable service is not available yet", 503);
    return adapter;
};

const logTaskError = (message, error, fields = {}) =>
    logger.error(message, {
        ...fields,
        err: { name: error?.name, code: error?.code, status: error?.status, message: error instanceof ProviderError ? error.message : undefined },
    });

// ---------- Background work ----------
// Webhooks must be answered fast, so their work runs after the response.
// In-process: if the server stops mid-task, Withings data is picked up by
// the poll; Terra data events are not replayed (see D18).
const pending = new Set();

const enqueue = (task, fn) => {
    const promise = Promise.resolve()
        .then(fn)
        .catch((error) => logTaskError("wearable task failed", error, { task }))
        .finally(() => pending.delete(promise));
    pending.add(promise);
    return promise;
};

// Tests and shutdown: wait until queued work is done.
const drainQueue = async () => {
    while (pending.size) await Promise.all([...pending]);
};

// ---------- Providers ----------

const listProviders = () =>
    ADAPTERS.map((adapter) => ({ provider: adapter.slug, name: adapter.name, configured: isAvailable(adapter) }));

// ---------- Connect ----------

const patientFor = async (userId) => {
    const patient = await Patient.findOne({ userId }).select("_id userId");
    if (!patient) throw httpError("Patient profile not found", 404);
    return patient;
};

// Returns { url, browserToken }. The caller sets browserToken as an
// httpOnly cookie: the callback must come back to the same browser.
const startConnect = async (userId, slug) => {
    const adapter = requireAdapter(slug);
    const patient = await patientFor(userId);
    const state = randomToken();
    const browserToken = randomToken();
    const record = {
        stateHash: sha256(state),
        browserHash: sha256(browserToken),
        userId,
        patientId: patient._id,
        provider: adapter.id,
        expiresAt: new Date(Date.now() + STATE_TTL_MS),
    };

    if (adapter.kind === "oauth") {
        await OAuthState.create(record);
        return { url: adapter.authorizationUrl({ state }), browserToken };
    }

    // Widget: the connection exists (PENDING) from now; Terra's auth webhook
    // tells us the account, and our callback confirms it was this browser.
    const connection = await WearableConnection.create({
        userId,
        patientId: patient._id,
        provider: adapter.id,
        status: "PENDING",
        reference: randomToken(),
        pendingExpiresAt: new Date(Date.now() + PENDING_TTL_MS),
    });
    const reference = (await WearableConnection.findById(connection._id).select("+reference")).reference;
    await OAuthState.create({ ...record, connectionId: connection._id });

    const callback = `${publicApiUrl()}/api/wearables/${adapter.slug}/callback?state=${encodeURIComponent(state)}`;

    try {
        const { url } = await adapter.createWidgetSession({
            reference,
            successUrl: callback,
            failureUrl: `${callback}&result=failure`,
        });
        return { url, browserToken };
    } catch (error) {
        await WearableConnection.deleteOne({ _id: connection._id });
        await OAuthState.deleteOne({ stateHash: record.stateHash });
        logTaskError("wearable connect failed", error, { provider: adapter.id, userId: String(userId) });
        throw httpError(`${adapter.name} is not responding right now. Please try again later.`, 502);
    }
};

const redirectTo = (params) => `${appUrl()}/patient/health?${new URLSearchParams(params)}`;

// Withings: store the tokens. A Withings account already ACTIVE for another
// patient is not taken over.
const saveWithingsConnection = async (state, tokens) => {
    const existing = await WearableConnection.findOne({ provider: "WITHINGS", providerUserId: tokens.providerUserId });

    if (existing && String(existing.userId) !== String(state.userId)) {
        if (existing.status === "ACTIVE") return null;
        await WearableConnection.deleteOne({ _id: existing._id });
    }

    const now = new Date();
    return WearableConnection.findOneAndUpdate(
        { provider: "WITHINGS", providerUserId: tokens.providerUserId, userId: state.userId },
        {
            $set: {
                patientId: state.patientId,
                status: "ACTIVE",
                accessToken: tokens.accessToken,
                refreshToken: tokens.refreshToken,
                tokenExpiresAt: tokens.expiresAt,
                scope: tokens.scope,
                providerAuthorizedAt: now,
                browserConfirmedAt: now,
            },
            $unset: { lastSyncError: 1 },
        },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );
};

// Makes a Terra connection ACTIVE once both the auth webhook and the
// browser have confirmed it (either can arrive first).
const activateIfReady = async (connectionId) => {
    const activated = await WearableConnection.findOneAndUpdate(
        {
            _id: connectionId,
            status: "PENDING",
            providerAuthorizedAt: { $ne: null },
            browserConfirmedAt: { $ne: null },
        },
        { $set: { status: "ACTIVE" }, $unset: { pendingExpiresAt: 1, reference: 1 } },
        { returnDocument: "after" }
    );

    if (activated) {
        logger.info("wearable connected", { event: "wearables.connected", provider: activated.provider, connectionId: String(activated._id), userId: String(activated.userId) });
    }

    return activated;
};

// GET /api/wearables/:provider/callback (no auth: a browser redirect).
// Always returns the web app URL to redirect to.
const handleCallback = async (slug, query, browserToken) => {
    const adapter = bySlug(slug);
    const fail = (error) => redirectTo({ error, provider: adapter?.slug || "unknown" });

    if (!adapter) return fail("unknown_provider");
    if (!isAvailable(adapter)) return fail("unavailable");

    const state = typeof query.state === "string" ? query.state : "";
    if (!state) return fail("invalid_state");

    // Single use: deleted as it is read.
    const record = await OAuthState.findOneAndDelete({ stateHash: sha256(state), provider: adapter.id });

    if (!record) return fail("invalid_state");
    if (record.expiresAt.getTime() < Date.now()) return fail("expired");
    if (!browserToken || sha256(browserToken) !== record.browserHash) return fail("invalid_state");

    const denied = typeof query.error === "string" || query.result === "failure";

    if (adapter.kind === "oauth") {
        if (denied) return fail("denied");
        if (typeof query.code !== "string" || !query.code) return fail("failed");

        let tokens;
        try {
            tokens = await adapter.exchangeCode(query.code);
        } catch (error) {
            logTaskError("wearable code exchange failed", error, { provider: adapter.id, userId: String(record.userId) });
            return fail("failed");
        }

        const connection = await saveWithingsConnection(record, tokens);
        if (!connection) return fail("already_linked");

        logger.info("wearable connected", { event: "wearables.connected", provider: adapter.id, connectionId: String(connection._id), userId: String(record.userId) });

        enqueue("withings.initial", async () => {
            await subscribeWithings(connection._id);
            await syncWithings(connection._id);
        });

        return redirectTo({ connected: adapter.slug });
    }

    // Widget (Terra).
    if (denied) {
        await removePending(record.connectionId);
        return fail("denied");
    }

    const connection = await WearableConnection.findOneAndUpdate(
        { _id: record.connectionId, userId: record.userId },
        { $set: { browserConfirmedAt: new Date() } },
        { returnDocument: "after" }
    );

    if (!connection) return fail("failed");
    if (connection.status === "ERROR" && connection.lastSyncError === "already_linked") return fail("already_linked");

    await activateIfReady(connection._id);
    return redirectTo({ connected: adapter.slug });
};

const removePending = async (connectionId) => {
    const connection = await WearableConnection.findOneAndDelete({ _id: connectionId, status: { $ne: "ACTIVE" } });
    if (connection?.provider === "TERRA" && connection.providerUserId) {
        await bySlug("terra").deauthenticate(connection.providerUserId).catch(() => {});
    }
};

// ---------- Connections ----------

const toView = (connection) => ({
    _id: connection._id,
    provider: byId(connection.provider)?.slug,
    sourceName: connection.sourceName || null,
    status: connection.status,
    lastSyncAt: connection.lastSyncAt || null,
    lastSyncError: connection.lastSyncError || null,
    readingsCount: connection.readingsCount || 0,
    createdAt: connection.createdAt,
});

const listConnections = async (userId) =>
    (await WearableConnection.find({ userId }).sort({ createdAt: -1 }).lean()).map(toView);

// Revokes our access at the provider where it can be done. Never throws.
const revokeAtProvider = async (connection) => {
    try {
        if (connection.provider === "TERRA") {
            if (!connection.providerUserId || !bySlug("terra").isConfigured()) return false;
            return await bySlug("terra").deauthenticate(connection.providerUserId);
        }

        if (connection.provider === "WITHINGS") {
            const withings = bySlug("withings");
            if (!connection.accessToken || !withings.isConfigured() || !publicApiUrl() || !connection.subscriptions?.length) return false;
            const token = await freshAccessToken(connection).catch(() => connection.accessToken);
            await withings.unsubscribe(token, withingsCallbackUrl(), connection.subscriptions);
            return true;
        }
    } catch (error) {
        logTaskError("wearable revoke failed", error, { provider: connection.provider, connectionId: String(connection._id) });
    }

    return false;
};

const disconnect = async (userId, connectionId) => {
    if (!mongoose.Types.ObjectId.isValid(connectionId)) throw httpError("Invalid connection id", 400);

    const connection = await WearableConnection.findOne({ _id: connectionId, userId }).select("+accessToken +refreshToken");
    if (!connection) throw httpError("Connection not found", 404);

    const providerRevoked = await revokeAtProvider(connection);
    await WearableConnection.deleteOne({ _id: connection._id });

    logger.info("wearable disconnected", { event: "wearables.disconnected", provider: connection.provider, connectionId: String(connection._id), userId: String(userId) });

    // Readings already imported stay in the record.
    return { deleted: true, providerRevoked };
};

// ---------- Ingest ----------

const ingestForConnection = async (connection, readings, now = new Date()) => {
    const patient = await Patient.findById(connection.patientId);
    if (!patient) return { accepted: 0, duplicates: 0, rejected: [] };

    const result = readings.length
        ? await ingestForPatient(patient, readings, { now })
        : { accepted: 0, duplicates: 0, rejected: [], alerts: [] };

    await WearableConnection.updateOne(
        { _id: connection._id },
        { $inc: { readingsCount: result.accepted }, $set: { lastSyncAt: now }, $unset: { lastSyncError: 1 } }
    );

    logger.info("wearable readings ingested", {
        event: "wearables.ingested",
        provider: connection.provider,
        connectionId: String(connection._id),
        accepted: result.accepted,
        duplicates: result.duplicates,
        rejected: result.rejected.length,
    });

    return result;
};

// ---------- Withings: tokens, subscriptions, sync ----------

const withingsCallbackUrl = () => `${publicApiUrl()}/api/wearables/webhooks/withings`;

const saveTokens = (connectionId, tokens) =>
    WearableConnection.updateOne(
        { _id: connectionId },
        { $set: { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, tokenExpiresAt: tokens.expiresAt } }
    );

// `connection` must have been loaded with +accessToken +refreshToken.
const freshAccessToken = async (connection, { force = false } = {}) => {
    const expiresSoon = !connection.tokenExpiresAt || connection.tokenExpiresAt.getTime() < Date.now() + 5 * 60000;
    if (!force && !expiresSoon) return connection.accessToken;

    let tokens;
    try {
        tokens = await bySlug("withings").refreshTokens(connection.refreshToken);
    } catch (error) {
        if (error instanceof ProviderError && !error.retryable) {
            throw new ProviderError("Withings refused the refresh token", { provider: "Withings", status: error.status, code: "refresh_failed" });
        }
        throw error;
    }

    await saveTokens(connection._id, tokens);
    Object.assign(connection, { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, tokenExpiresAt: tokens.expiresAt });
    return tokens.accessToken;
};

const subscribeWithings = async (connectionId) => {
    if (!publicApiUrl()) return [];

    const connection = await WearableConnection.findById(connectionId).select("+accessToken +refreshToken");
    if (!connection || connection.status !== "ACTIVE") return [];

    const applis = await bySlug("withings").subscribe(await freshAccessToken(connection), withingsCallbackUrl());
    await WearableConnection.updateOne({ _id: connectionId }, { $set: { subscriptions: applis } });
    return applis;
};

const markNeedsReconnect = (connectionId) =>
    WearableConnection.updateOne(
        { _id: connectionId },
        { $set: { status: "ERROR", lastSyncError: "reauthorize" }, $unset: { accessToken: 1, refreshToken: 1, syncLockUntil: 1 } }
    );

// Pulls everything new for one Withings connection. One sync at a time per
// connection (across instances), via a lease on syncLockUntil.
const syncWithings = async (connectionId, { now = new Date() } = {}) => {
    const connection = await WearableConnection.findOneAndUpdate(
        {
            _id: connectionId,
            provider: "WITHINGS",
            status: "ACTIVE",
            $or: [{ syncLockUntil: null }, { syncLockUntil: { $lt: now } }],
        },
        { $set: { syncLockUntil: new Date(now.getTime() + SYNC_LOCK_MS) } },
        { returnDocument: "after" }
    ).select("+accessToken +refreshToken");

    if (!connection) return { skipped: true };

    const withings = bySlug("withings");
    const since = connection.lastSyncAt
        ? new Date(connection.lastSyncAt.getTime() - 3600 * 1000)
        : new Date(now.getTime() - INITIAL_SYNC_DAYS * 86400000);

    try {
        let readings;

        try {
            readings = await withings.fetchReadings(await freshAccessToken(connection), { since, now });
        } catch (error) {
            if (error.code !== "unauthorized") throw error;
            // The token was revoked or expired early: refresh once.
            readings = await withings.fetchReadings(await freshAccessToken(connection, { force: true }), { since, now });
        }

        return await ingestForConnection(connection, readings, now);
    } catch (error) {
        if (error instanceof ProviderError && ["unauthorized", "refresh_failed"].includes(error.code)) {
            // Refresh refused or still unauthorized: the patient must
            // connect again. Tokens are dropped.
            await markNeedsReconnect(connection._id);
            logger.warn("wearable needs reconnecting", { event: "wearables.reauthorize", provider: "WITHINGS", connectionId: String(connection._id) });
            return { error: "reauthorize" };
        }

        await WearableConnection.updateOne({ _id: connection._id }, { $set: { lastSyncError: error.code || "sync_failed" } });
        throw error;
    } finally {
        await WearableConnection.updateOne({ _id: connection._id }, { $unset: { syncLockUntil: 1 } });
    }
};

// ---------- Webhooks ----------

// Withings notifications are not signed. They only tell us which account
// has new data; we then fetch it with our own token, so a forged call can
// at most trigger a sync.
const handleWithingsNotification = async (rawBody) => {
    const notification = bySlug("withings").parseNotification(rawBody);
    if (!notification) return;

    const connection = await WearableConnection.findOne({ provider: "WITHINGS", providerUserId: notification.providerUserId });
    if (!connection) return;

    // appli 46: the person deleted their Withings account or unlinked us.
    if (notification.appli === 46 && ["delete", "unlink"].includes(notification.action)) {
        await WearableConnection.updateOne(
            { _id: connection._id },
            { $set: { status: "REVOKED" }, $unset: { accessToken: 1, refreshToken: 1, subscriptions: 1 } }
        );
        return;
    }

    if (connection.status !== "ACTIVE") return;

    await WearableConnection.updateOne({ _id: connection._id }, { $set: { lastWebhookAt: new Date() } });
    await syncWithings(connection._id);
};

const handleTerraAuth = async (event) => {
    const reference = event.reference_id || event.user?.reference_id;
    if (typeof reference !== "string" || !reference) return;

    const connection = await WearableConnection.findOne({ provider: "TERRA", reference, status: "PENDING" });
    if (!connection) return;

    const terraUserId = event.user?.user_id;

    if (event.status !== "success" || typeof terraUserId !== "string") {
        await WearableConnection.deleteOne({ _id: connection._id });
        return;
    }

    const other = await WearableConnection.findOne({ provider: "TERRA", providerUserId: terraUserId, _id: { $ne: connection._id } });

    if (other) {
        if (String(other.userId) !== String(connection.userId) && other.status === "ACTIVE") {
            await WearableConnection.updateOne({ _id: connection._id }, { $set: { status: "ERROR", lastSyncError: "already_linked" } });
            return;
        }
        // The same account connected again (or a stale record): keep the new one.
        await WearableConnection.deleteOne({ _id: other._id });
    }

    await WearableConnection.updateOne(
        { _id: connection._id },
        {
            $set: {
                providerUserId: terraUserId,
                sourceName: typeof event.user.provider === "string" ? event.user.provider.slice(0, 60) : undefined,
                providerAuthorizedAt: new Date(),
            },
        }
    );

    await activateIfReady(connection._id);
};

const handleTerraEvent = async (event) => {
    switch (event?.type) {
        case "auth":
            return handleTerraAuth(event);

        case "deauth":
        case "access_revoked":
            if (typeof event.user?.user_id === "string") {
                await WearableConnection.updateOne(
                    { provider: "TERRA", providerUserId: event.user.user_id },
                    { $set: { status: "REVOKED" } }
                );
            }
            return undefined;

        case "user_reauth":
            if (typeof event.old_user?.user_id === "string" && typeof event.new_user?.user_id === "string") {
                await WearableConnection.updateOne(
                    { provider: "TERRA", providerUserId: event.old_user.user_id },
                    { $set: { providerUserId: event.new_user.user_id } }
                );
            }
            return undefined;

        case "body":
        case "daily":
        case "sleep": {
            if (typeof event.user?.user_id !== "string") return undefined;
            const connection = await WearableConnection.findOne({ provider: "TERRA", providerUserId: event.user.user_id, status: "ACTIVE" });
            if (!connection) return undefined;

            const now = new Date();
            await WearableConnection.updateOne({ _id: connection._id }, { $set: { lastWebhookAt: now } });
            return ingestForConnection(connection, bySlug("terra").mapDataEvent(event, now), now);
        }

        default:
            // activity, healthcheck, processing notices...: acknowledged only.
            return undefined;
    }
};

// POST /api/wearables/webhooks/:provider. Returns the HTTP status to send;
// the work itself is queued.
const receiveWebhook = (slug, rawBody, headers) => {
    const adapter = bySlug(slug);
    if (!adapter) return 404;
    if (!adapter.isConfigured()) return 503;

    const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(typeof rawBody === "string" ? rawBody : "");

    if (adapter.id === "WITHINGS") {
        enqueue("withings.webhook", () => handleWithingsNotification(body.toString("utf8")));
        return 200;
    }

    // Terra: signed. A bad signature gets 401 (Terra retries non-2xx).
    if (!adapter.verifySignature(body, headers["terra-signature"] || headers["x-terra-signature"])) {
        logger.warn("wearable webhook signature rejected", { event: "wearables.bad_signature", provider: adapter.id });
        return 401;
    }

    let event;
    try {
        event = JSON.parse(body.toString("utf8"));
    } catch {
        return 400;
    }

    enqueue(`terra.${typeof event?.type === "string" ? event.type.slice(0, 30) : "unknown"}`, () => handleTerraEvent(event));
    return 200;
};

// ---------- Scheduled work ----------

// Polls Withings connections that have not synced recently (missed or
// unavailable webhooks) and removes abandoned pending connections.
const runWearableSweep = async (now = new Date()) => {
    const summary = { polled: 0, pendingRemoved: 0 };

    if (bySlug("withings").isConfigured()) {
        const due = await WearableConnection.find({
            provider: "WITHINGS",
            status: "ACTIVE",
            $or: [{ lastSyncAt: null }, { lastSyncAt: { $lt: new Date(now.getTime() - POLL_AFTER_MS) } }],
        })
            .select("_id")
            .limit(200)
            .lean();

        for (const { _id } of due) {
            try {
                await syncWithings(_id, { now });
                summary.polled += 1;
            } catch (error) {
                logTaskError("wearable poll failed", error, { connectionId: String(_id) });
            }
        }
    }

    const abandoned = await WearableConnection.find({ status: { $in: ["PENDING", "ERROR"] }, pendingExpiresAt: { $lt: now } })
        .select("_id")
        .lean();

    for (const { _id } of abandoned) {
        await removePending(_id);
        summary.pendingRemoved += 1;
    }

    return summary;
};

// ---------- Privacy (DPDP export and erasure) ----------

const exportForUser = async (userId) =>
    (await WearableConnection.find({ userId }).sort({ createdAt: -1 }).lean()).map((connection) => ({
        ...toView(connection),
        providerName: byId(connection.provider)?.name,
    }));

const eraseForUser = async (userId) => {
    const connections = await WearableConnection.find({ userId }).select("+accessToken +refreshToken");

    for (const connection of connections) {
        await revokeAtProvider(connection);
    }

    await OAuthState.deleteMany({ userId });
    return (await WearableConnection.deleteMany({ userId })).deletedCount;
};

module.exports = {
    STATE_TTL_MS,
    listProviders,
    startConnect,
    handleCallback,
    listConnections,
    disconnect,
    receiveWebhook,
    syncWithings,
    subscribeWithings,
    runWearableSweep,
    drainQueue,
    exportForUser,
    eraseForUser,
};
