// Withings public health data API (OAuth 2.0, direct; no aggregator).
//
// Endpoints and codes, checked against developer.withings.com (Nov 2026):
//   authorize   GET  https://account.withings.com/oauth2_user/authorize2
//               response_type=code, client_id, scope, redirect_uri, state
//   token       POST https://wbsapi.withings.net/v2/oauth2
//               action=requesttoken, grant_type=authorization_code|refresh_token
//               -> { status: 0, body: { userid, access_token, refresh_token,
//                    expires_in (10800), scope, token_type } }
//               Refresh tokens rotate; the previous one stays valid 8 h.
//   measures    POST https://wbsapi.withings.net/measure action=getmeas
//               meastypes, category, lastupdate, offset; value = value*10^unit;
//               loop while body.more.
//               meastype: 1 weight kg, 9 diastolic, 10 systolic, 11 heart
//               pulse, 12 temperature, 54 SpO2 %, 71 body temperature.
//   activity    POST https://wbsapi.withings.net/v2/measure action=getactivity
//               startdateymd, enddateymd, data_fields=steps
//   sleep       POST https://wbsapi.withings.net/v2/sleep action=getsummary
//               startdateymd, enddateymd, data_fields=total_sleep_time
//   notify      POST https://wbsapi.withings.net/notify action=subscribe|revoke
//               callbackurl, appli. Withings checks the URL with HEAD, needs
//               https (no localhost/IPs), and wants 200 within 2 s.
//               appli: 1 weight/body, 2 temperature, 4 BP + heart rate +
//               SpO2, 16 activity, 44 sleep, 46 user profile change.
//   callback    application/x-www-form-urlencoded: userid, appli, startdate,
//               enddate (+ action for appli 46: delete/unlink/update).
// Not verified against live docs (inferred, marked in DECISIONS D18):
//   - the response shapes of getactivity (body.activities[].date/steps/
//     timezone) and getsummary (body.series[].date/enddate/
//     data.total_sleep_time in seconds), and their more/offset paging;
//   - that notify subscribe/revoke accept the Bearer header (the token
//     can also be sent as access_token, which we do not use).
//   - Withings has no unsigned OAuth revoke for public apps: disconnecting
//     revokes our notification subscriptions and deletes our tokens; the
//     patient can also remove the app in their Withings account.
const { ProviderError, form, httpRequest, isNumber, noonIst, todayInZone } = require("./common");

const NAME = "Withings";
const SCOPE = "user.info,user.metrics,user.activity";
const MEASURE_TYPES = [1, 9, 10, 11, 12, 54, 71];
const APPLIS = [1, 2, 4, 16, 44];

const apiUrl = () => (process.env.WITHINGS_API_URL || "https://wbsapi.withings.net").replace(/\/$/, "");
const authUrl = () => (process.env.WITHINGS_AUTH_URL || "https://account.withings.com").replace(/\/$/, "");

const isConfigured = () =>
    Boolean(process.env.WITHINGS_CLIENT_ID && process.env.WITHINGS_CLIENT_SECRET && process.env.WITHINGS_REDIRECT_URI);

const authorizationUrl = ({ state }) => {
    const params = new URLSearchParams({
        response_type: "code",
        client_id: process.env.WITHINGS_CLIENT_ID,
        scope: SCOPE,
        redirect_uri: process.env.WITHINGS_REDIRECT_URI,
        state,
    });
    return `${authUrl()}/oauth2_user/authorize2?${params}`;
};

// Withings answers HTTP 200 with its own `status` (0 = OK). 401 means the
// access token is invalid/expired; 601 is rate limiting.
const call = async (path, params, accessToken) => {
    const { status, data } = await httpRequest(NAME, `${apiUrl()}${path}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: form(params),
    });

    if (status >= 500) throw new ProviderError("Withings server error", { provider: NAME, status, code: "provider_error", retryable: true });
    if (!data || typeof data.status !== "number") throw new ProviderError("Unexpected Withings response", { provider: NAME, status, code: "provider_error", retryable: true });

    if (data.status !== 0) {
        const code = data.status === 401 ? "unauthorized" : data.status === 601 ? "rate_limited" : "provider_error";
        throw new ProviderError(`Withings status ${data.status}`, { provider: NAME, status: data.status, code, retryable: code === "rate_limited" });
    }

    return data.body || {};
};

const toTokens = (body) => {
    if (!body.access_token || !body.refresh_token || body.userid === undefined) {
        throw new ProviderError("Withings token response incomplete", { provider: NAME, code: "provider_error" });
    }

    return {
        providerUserId: String(body.userid),
        accessToken: body.access_token,
        refreshToken: body.refresh_token,
        expiresAt: new Date(Date.now() + (Number(body.expires_in) || 10800) * 1000),
        scope: typeof body.scope === "string" ? body.scope.slice(0, 200) : undefined,
    };
};

const exchangeCode = async (code) =>
    toTokens(
        await call("/v2/oauth2", {
            action: "requesttoken",
            grant_type: "authorization_code",
            client_id: process.env.WITHINGS_CLIENT_ID,
            client_secret: process.env.WITHINGS_CLIENT_SECRET,
            code,
            redirect_uri: process.env.WITHINGS_REDIRECT_URI,
        })
    );

const refreshTokens = async (refreshToken) =>
    toTokens(
        await call("/v2/oauth2", {
            action: "requesttoken",
            grant_type: "refresh_token",
            client_id: process.env.WITHINGS_CLIENT_ID,
            client_secret: process.env.WITHINGS_CLIENT_SECRET,
            refresh_token: refreshToken,
        })
    );

// Returns the applis subscribed. Each failure is skipped (e.g. an http
// callback URL in development); polling still keeps data current.
const subscribe = async (accessToken, callbackUrl) => {
    const done = [];

    for (const appli of APPLIS) {
        try {
            await call("/notify", { action: "subscribe", callbackurl: callbackUrl, appli }, accessToken);
            done.push(appli);
        } catch (error) {
            if (error.code === "unauthorized") throw error;
        }
    }

    return done;
};

const unsubscribe = async (accessToken, callbackUrl, applis = APPLIS) => {
    let revoked = 0;

    for (const appli of applis) {
        try {
            await call("/notify", { action: "revoke", callbackurl: callbackUrl, appli }, accessToken);
            revoked += 1;
        } catch {
            // Already gone, or token revoked by the patient.
        }
    }

    return revoked;
};

// ---------- Mapping (pure) ----------

const SOURCE_APP = "WITHINGS";

const scaled = (measure) => measure.value * 10 ** measure.unit;

// measuregrps -> vitals readings. Only real measurements (category 1).
const mapMeasureGroups = (groups = []) => {
    const readings = [];

    for (const group of groups) {
        if (group.category !== undefined && group.category !== 1) continue;
        if (!isNumber(group.date) || !Array.isArray(group.measures)) continue;

        const measuredAt = new Date(group.date * 1000).toISOString();
        const values = new Map();
        for (const measure of group.measures) {
            if (isNumber(measure?.value) && isNumber(measure?.unit) && isNumber(measure?.type)) {
                values.set(measure.type, scaled(measure));
            }
        }

        const device = typeof group.model === "string" ? group.model : undefined;
        const source = (kind) => ({ kind, app: SOURCE_APP, ...(device ? { device } : {}) });
        const id = (suffix) => `withings:${group.grpid}:${suffix}`;
        const fromCuffOrScale = values.has(10) || values.has(9) || values.has(1);

        if (values.has(10) && values.has(9)) {
            readings.push({
                type: "BLOOD_PRESSURE",
                systolic: Math.round(values.get(10)),
                diastolic: Math.round(values.get(9)),
                measuredAt,
                source: source("CLINICAL_DEVICE"),
                externalId: id("BP"),
            });
        }

        if (values.has(11)) {
            readings.push({
                type: "HEART_RATE",
                value: Math.round(values.get(11)),
                measuredAt,
                source: source(fromCuffOrScale ? "CLINICAL_DEVICE" : "WEARABLE"),
                externalId: id("HR"),
            });
        }

        if (values.has(54)) {
            readings.push({ type: "SPO2", value: Math.round(values.get(54)), measuredAt, source: source("WEARABLE"), externalId: id("SPO2") });
        }

        // Body temperature (71, thermometers); plain temperature (12) only
        // when no body temperature is in the group. Skin temperature (73)
        // is not body temperature and is ignored.
        const temperature = values.has(71) ? values.get(71) : values.get(12);
        if (isNumber(temperature)) {
            readings.push({ type: "TEMPERATURE", value: Math.round(temperature * 10) / 10, measuredAt, source: source("CLINICAL_DEVICE"), externalId: id("TEMP") });
        }

        if (values.has(1)) {
            readings.push({ type: "WEIGHT", value: Math.round(values.get(1) * 10) / 10, measuredAt, source: source("CLINICAL_DEVICE"), externalId: id("WEIGHT") });
        }
    }

    return readings;
};

// One STEPS total per completed day (today's count is still growing).
const mapActivities = (activities = [], now = new Date()) =>
    activities
        .filter((a) => typeof a?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.date) && isNumber(a.steps) && a.steps > 0)
        .filter((a) => a.date < todayInZone(a.timezone || "Asia/Kolkata", now))
        .map((a) => ({
            type: "STEPS",
            value: Math.round(a.steps),
            measuredAt: noonIst(a.date).toISOString(),
            source: { kind: "WEARABLE", app: SOURCE_APP },
            externalId: `withings:steps:${a.date}`,
        }));

// One SLEEP reading (minutes asleep) per night, at wake-up time.
const mapSleepSummaries = (series = []) =>
    series
        .filter((s) => isNumber(s?.data?.total_sleep_time) && isNumber(s.enddate) && s.data.total_sleep_time > 0)
        .map((s) => ({
            type: "SLEEP",
            value: Math.min(1440, Math.round(s.data.total_sleep_time / 60)),
            measuredAt: new Date(s.enddate * 1000).toISOString(),
            source: { kind: "WEARABLE", app: SOURCE_APP },
            externalId: `withings:sleep:${s.id ?? s.enddate}`,
        }));

// ---------- Fetching ----------

const ymd = (date) => date.toISOString().slice(0, 10);

const paged = async (path, params, accessToken, key) => {
    const items = [];
    let offset;

    for (let page = 0; page < 50; page += 1) {
        const body = await call(path, { ...params, offset }, accessToken);
        items.push(...(Array.isArray(body[key]) ? body[key] : []));
        if (!body.more || body.offset === undefined) break;
        offset = body.offset;
    }

    return items;
};

// Everything changed since `since` (Date). Returns vitals readings.
const fetchReadings = async (accessToken, { since, now = new Date() }) => {
    const groups = await paged(
        "/measure",
        { action: "getmeas", meastypes: MEASURE_TYPES.join(","), category: 1, lastupdate: Math.floor(since.getTime() / 1000) },
        accessToken,
        "measuregrps"
    );

    // Day-based APIs: from the day before `since`, so a day that has just
    // completed is picked up.
    const range = { startdateymd: ymd(new Date(since.getTime() - 86400000)), enddateymd: ymd(now) };
    // Steps and sleep are extras: if either call fails (other than for the
    // token), measurements are still stored and the next sync retries.
    const optional = (promise) =>
        promise.catch((error) => {
            if (error.code === "unauthorized") throw error;
            return [];
        });
    const activities = await optional(paged("/v2/measure", { action: "getactivity", data_fields: "steps", ...range }, accessToken, "activities"));
    const sleep = await optional(paged("/v2/sleep", { action: "getsummary", data_fields: "total_sleep_time", ...range }, accessToken, "series"));

    return [...mapMeasureGroups(groups), ...mapActivities(activities, now), ...mapSleepSummaries(sleep)];
};

// Callback body (form-encoded). Returns null when unusable.
const parseNotification = (rawBody) => {
    const params = new URLSearchParams(rawBody || "");
    const userId = params.get("userid");
    if (!userId || !/^\d{1,20}$/.test(userId)) return null;

    return {
        providerUserId: userId,
        appli: Number(params.get("appli")) || null,
        action: params.get("action") || null,
    };
};

module.exports = {
    id: "WITHINGS",
    slug: "withings",
    name: NAME,
    kind: "oauth",
    APPLIS,
    isConfigured,
    authorizationUrl,
    exchangeCode,
    refreshTokens,
    subscribe,
    unsubscribe,
    fetchReadings,
    parseNotification,
    mapMeasureGroups,
    mapActivities,
    mapSleepSummaries,
};
