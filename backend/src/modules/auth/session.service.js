// Sessions: short-lived access JWTs plus rotating refresh tokens stored
// server-side (hashed), with reuse detection. See docs/SECURITY.md.
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const Session = require("./session.model");
const User = require("./auth.model");
const { logger } = require("../../utils/logger");
const { normalizeLanguage } = require("../../i18n");

const DURATION = /^(\d+)\s*(s|m|h|d)?$/i;
const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400 };

const parseDurationSeconds = (value, fallback) => {
    const match = String(value ?? "").trim().match(DURATION);

    if (!match) {
        return fallback;
    }

    return Number(match[1]) * UNIT_SECONDS[(match[2] || "s").toLowerCase()];
};

// ACCESS_TOKEN_TTL       access JWT lifetime (default 15m)
// REFRESH_TOKEN_TTL      idle lifetime of a session, renewed on each refresh (30d)
// SESSION_MAX_AGE        absolute lifetime; sign in again after this (90d)
// REFRESH_REUSE_GRACE    a just-rotated token may be replayed this long (10s),
//                        so two tabs refreshing at once don't sign out
const accessTtlSeconds = () => parseDurationSeconds(process.env.ACCESS_TOKEN_TTL, 15 * 60);
const refreshTtlSeconds = () => parseDurationSeconds(process.env.REFRESH_TOKEN_TTL, 30 * 86400);
const maxAgeSeconds = () => parseDurationSeconds(process.env.SESSION_MAX_AGE, 90 * 86400);
const reuseGraceSeconds = () => parseDurationSeconds(process.env.REFRESH_REUSE_GRACE, 10);

const PREVIOUS_TOKENS_KEPT = 20;

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const sessionExpired = () => httpError("Your session has ended. Please sign in again.", 401);

const newSecret = () => crypto.randomBytes(32).toString("base64url");

const publicUser = (user) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone,
    isActive: user.isActive,
    preferredLanguage: normalizeLanguage(user.preferredLanguage),
});

// ---------- Access tokens ----------

const signAccessToken = (user, sessionId) =>
    jwt.sign(
        {
            userId: user._id.toString(),
            role: user.role,
            sid: sessionId.toString(),
            tv: user.tokenVersion || 0,
        },
        process.env.JWT_SECRET,
        {
            algorithm: "HS256",
            expiresIn: accessTtlSeconds(),
            jwtid: crypto.randomUUID(),
        }
    );

// Verifies the signature and expiry, then that the session is still live
// (so logout, revocation and password changes take effect immediately).
// Returns req.user ({ userId, role, sid, jti }) or null.
const authenticateAccessToken = async (token) => {
    if (!token || typeof token !== "string") {
        return null;
    }

    let claims;

    try {
        claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    } catch {
        return null;
    }

    if (!claims.sid || !mongoose.Types.ObjectId.isValid(claims.sid)) {
        return null;
    }

    const session = await Session.findById(claims.sid)
        .select("userId revokedAt expiresAt tokenVersion")
        .lean();

    if (
        !session ||
        session.revokedAt ||
        session.expiresAt <= new Date() ||
        session.userId.toString() !== claims.userId ||
        session.tokenVersion !== (claims.tv || 0)
    ) {
        return null;
    }

    return {
        userId: claims.userId,
        role: claims.role,
        sid: claims.sid,
        jti: claims.jti,
    };
};

// ---------- Refresh tokens ----------

const parseRefreshToken = (token) => {
    if (typeof token !== "string") {
        return null;
    }

    const [sessionId, secret, ...extra] = token.split(".");

    if (extra.length || !secret || !mongoose.Types.ObjectId.isValid(sessionId)) {
        return null;
    }

    return { sessionId, secret };
};

const shortUserAgent = (userAgent) =>
    typeof userAgent === "string" ? userAgent.slice(0, 300) : undefined;

const createSession = async (user, { client = "web", userAgent, ip } = {}) => {
    const now = Date.now();
    const secret = newSecret();
    const absoluteExpiresAt = new Date(now + maxAgeSeconds() * 1000);

    const session = await Session.create({
        userId: user._id,
        tokenHash: sha256(secret),
        tokenVersion: user.tokenVersion || 0,
        client,
        userAgent: shortUserAgent(userAgent),
        ip,
        lastUsedAt: new Date(now),
        expiresAt: new Date(Math.min(now + refreshTtlSeconds() * 1000, absoluteExpiresAt.getTime())),
        absoluteExpiresAt,
    });

    return {
        session,
        refreshToken: `${session._id}.${secret}`,
        accessToken: signAccessToken(user, session._id),
        expiresIn: accessTtlSeconds(),
    };
};

// Lazily required: config/socket requires models, and models must not
// require the socket layer at load time.
const disconnectRooms = (rooms) => {
    const { disconnectRoom } = require("../../config/socket");
    rooms.forEach((room) => disconnectRoom(room));
};

const revokeSession = async (sessionId, reason, filter = {}) => {
    const result = await Session.updateOne(
        { _id: sessionId, revokedAt: null, ...filter },
        { $set: { revokedAt: new Date(), revokedReason: reason } }
    );

    disconnectRooms([`session:${sessionId}`]);

    return result.modifiedCount > 0;
};

const revokeAllSessions = async (userId, reason, { exceptSessionId } = {}) => {
    const filter = { userId, revokedAt: null };

    if (exceptSessionId) {
        filter._id = { $ne: exceptSessionId };
    }

    const sessions = await Session.find(filter).select("_id").lean();

    await Session.updateMany(filter, {
        $set: { revokedAt: new Date(), revokedReason: reason },
    });

    disconnectRooms(sessions.map(({ _id }) => `session:${_id}`));

    return sessions.length;
};

// Exchanges a refresh token for a new access token and a new refresh token.
// Returns { user, accessToken, expiresIn, refreshToken | null }. refreshToken
// is null when a just-rotated token was replayed within the grace window:
// the caller already holds (or is about to receive) the newer one.
const rotateRefreshToken = async (token, { userAgent, ip } = {}) => {
    const parsed = parseRefreshToken(token);

    if (!parsed) {
        throw sessionExpired();
    }

    const hash = sha256(parsed.secret);
    let session = await Session.findById(parsed.sessionId);

    if (!session) {
        throw sessionExpired();
    }

    const now = new Date();

    if (!session.revokedAt && session.tokenHash === hash) {
        const user = await User.findById(session.userId);

        if (
            !user ||
            !user.isActive ||
            user.deletedAt ||
            (user.tokenVersion || 0) !== session.tokenVersion
        ) {
            await revokeSession(session._id, "PASSWORD_CHANGED");
            throw sessionExpired();
        }

        if (session.expiresAt <= now || session.absoluteExpiresAt <= now) {
            throw sessionExpired();
        }

        const secret = newSecret();
        const rotated = await Session.findOneAndUpdate(
            { _id: session._id, tokenHash: hash, revokedAt: null },
            {
                $set: {
                    tokenHash: sha256(secret),
                    lastUsedAt: now,
                    expiresAt: new Date(
                        Math.min(
                            now.getTime() + refreshTtlSeconds() * 1000,
                            session.absoluteExpiresAt.getTime()
                        )
                    ),
                    ...(userAgent && { userAgent: shortUserAgent(userAgent) }),
                    ...(ip && { ip }),
                },
                $push: {
                    previousTokens: {
                        $each: [{ hash, rotatedAt: now }],
                        $slice: -PREVIOUS_TOKENS_KEPT,
                    },
                },
            },
            { returnDocument: "after" }
        );

        if (rotated) {
            return {
                user,
                session: rotated,
                accessToken: signAccessToken(user, rotated._id),
                expiresIn: accessTtlSeconds(),
                refreshToken: `${rotated._id}.${secret}`,
            };
        }

        // Another request rotated this token a moment ago; judge it as a
        // replay below.
        session = await Session.findById(parsed.sessionId);
    }

    const previous = session?.previousTokens.find((entry) => entry.hash === hash);

    if (!previous) {
        throw sessionExpired();
    }

    const isLatestRotation =
        session.previousTokens[session.previousTokens.length - 1]?.hash === hash;
    const withinGrace =
        now.getTime() - previous.rotatedAt.getTime() <= reuseGraceSeconds() * 1000;

    if (!session.revokedAt && isLatestRotation && withinGrace) {
        const user = await User.findById(session.userId);

        if (user?.isActive && (user.tokenVersion || 0) === session.tokenVersion) {
            return {
                user,
                session,
                accessToken: signAccessToken(user, session._id),
                expiresIn: accessTtlSeconds(),
                refreshToken: null,
            };
        }
    }

    // A rotated token came back: someone holds a copy. Kill the family.
    if (!session.revokedAt) {
        await revokeSession(session._id, "REUSE_DETECTED");
    }

    logger.warn("refresh token reuse detected; session revoked", {
        event: "auth.refresh_reuse",
        userId: session.userId.toString(),
        sessionId: session._id.toString(),
    });

    throw sessionExpired();
};

// Revokes the session a refresh token belongs to (logout). Unknown or
// already-revoked tokens are ignored.
const revokeByRefreshToken = async (token, reason = "LOGOUT") => {
    const parsed = parseRefreshToken(token);

    if (!parsed) {
        return false;
    }

    const hash = sha256(parsed.secret);

    return revokeSession(parsed.sessionId, reason, {
        $or: [{ tokenHash: hash }, { "previousTokens.hash": hash }],
    });
};

const describeDevice = (userAgent = "") => {
    const browser =
        (/Edg\//.test(userAgent) && "Edge") ||
        (/OPR\/|Opera/.test(userAgent) && "Opera") ||
        (/Chrome\//.test(userAgent) && "Chrome") ||
        (/Firefox\//.test(userAgent) && "Firefox") ||
        (/Safari\//.test(userAgent) && "Safari") ||
        (/okhttp|Expo|ReactNative/i.test(userAgent) && "Arogya Mitra app") ||
        null;
    const os =
        (/Android/.test(userAgent) && "Android") ||
        (/iPhone|iPad|iOS/.test(userAgent) && "iOS") ||
        (/Windows/.test(userAgent) && "Windows") ||
        (/Mac OS X|Macintosh/.test(userAgent) && "macOS") ||
        (/Linux/.test(userAgent) && "Linux") ||
        null;

    return [browser, os].filter(Boolean).join(" on ") || "Unknown device";
};

const listSessions = async (userId, currentSessionId) => {
    const now = new Date();
    const sessions = await Session.find({
        userId,
        revokedAt: null,
        expiresAt: { $gt: now },
    })
        .select("client userAgent lastUsedAt createdAt expiresAt")
        .sort({ lastUsedAt: -1 })
        .lean();

    return sessions.map((session) => ({
        id: session._id,
        client: session.client,
        device: describeDevice(session.userAgent),
        userAgent: session.userAgent,
        createdAt: session.createdAt,
        lastUsedAt: session.lastUsedAt,
        expiresAt: session.expiresAt,
        current: session._id.toString() === currentSessionId,
    }));
};

module.exports = {
    accessTtlSeconds,
    refreshTtlSeconds,
    publicUser,
    signAccessToken,
    authenticateAccessToken,
    createSession,
    rotateRefreshToken,
    revokeSession,
    revokeAllSessions,
    revokeByRefreshToken,
    listSessions,
    describeDevice,
    sha256,
};
