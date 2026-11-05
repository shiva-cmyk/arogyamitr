// ICE servers for the browser's RTCPeerConnection.
//
// STUN finds each side's public address; TURN relays media when a direct
// path is impossible (symmetric NAT, strict corporate or mobile networks).
// TURN credentials follow the "TURN REST API" convention used by coturn
// (use-auth-secret): username "<expiry>:<userId>", credential
// base64(HMAC-SHA1(secret, username)). They expire, so a leaked one is
// useless after the TTL.
const crypto = require("crypto");

const STUN_URLS = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];
const DEFAULT_TTL_SECONDS = 2 * 60 * 60;

const parseUrls = (value) =>
    String(value || "")
        .split(",")
        .map((url) => url.trim())
        .filter(Boolean);

const turnCredential = (secret, username) =>
    crypto.createHmac("sha1", secret).update(username).digest("base64");

const buildIceServers = (userId, { now = new Date(), env = process.env } = {}) => {
    const iceServers = [{ urls: STUN_URLS }];
    const turnUrls = parseUrls(env.TURN_URLS);
    const secret = env.TURN_SECRET;

    if (turnUrls.length === 0 || !secret) {
        return { iceServers, relay: false, expiresAt: null };
    }

    const ttl = Number.parseInt(env.TURN_TTL_SECONDS, 10) > 0
        ? Number.parseInt(env.TURN_TTL_SECONDS, 10)
        : DEFAULT_TTL_SECONDS;
    const expiry = Math.floor(now.getTime() / 1000) + ttl;
    const username = `${expiry}:${userId}`;

    iceServers.push({
        urls: turnUrls,
        username,
        credential: turnCredential(secret, username),
    });

    return { iceServers, relay: true, expiresAt: new Date(expiry * 1000) };
};

module.exports = {
    STUN_URLS,
    DEFAULT_TTL_SECONDS,
    buildIceServers,
    turnCredential,
};
