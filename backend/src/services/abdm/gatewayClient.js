// Low-level ABDM client: session token, ABDM public key, encryption and
// HTTP with ABDM's standard headers.
//
// Never log request or response bodies here: they carry ABHA numbers,
// OTPs and demographic data.
//
// Sources (Nov 2026; see docs/ABDM_INTEGRATION.md for links):
// - Session: POST {gateway}/api/hiecm/gateway/v3/sessions with clientId,
//   clientSecret and grantType "client_credentials"; returns accessToken and
//   expiresIn (seconds). Headers REQUEST-ID (UUID), TIMESTAMP (ISO 8601)
//   and X-CM-ID (sbx | abdm).
// - Encryption: ABHA v3 APIs expect identifiers and OTPs encrypted with
//   ABDM's RSA public key using RSA/ECB/OAEPWithSHA-1AndMGF1Padding, base64
//   encoded (community ABDM docs and the ABDM developer forum; the official
//   Swagger is behind sandbox login).
// - Public key: GET {abha}/abha/api/v3/profile/public/certificate.
//   [UNVERIFIED path; older docs use healthidsbx.../api/v1/auth/cert. Set
//   ABDM_CERT_PATH to override.] Accepts a JSON body with `publicKey`
//   (base64 DER, SPKI or X.509) or a PEM text body.
const crypto = require("crypto");

const { getAbdmConfig } = require("./config");

const SESSION_PATH = "/api/hiecm/gateway/v3/sessions";
const DEFAULT_CERT_PATH = "/abha/api/v3/profile/public/certificate";
const TOKEN_REFRESH_MARGIN_MS = 60 * 1000;
const PUBLIC_KEY_TTL_MS = 6 * 60 * 60 * 1000;

class AbdmError extends Error {
    // gatewayFault: the failure is in our own setup (credentials, keys),
    // never something the patient can fix by changing their input.
    constructor(message, { upstreamStatus, code, gatewayFault = false } = {}) {
        super(message);
        this.name = "AbdmError";
        this.upstreamStatus = upstreamStatus;
        this.code = code;
        this.gatewayFault = gatewayFault;
    }
}

let tokenCache = null; // { key, token, expiresAt }
let tokenPromise = null;
let keyCache = null; // { key, publicKey, expiresAt }
const stats = { sessionRequests: 0, certificateRequests: 0 };

const notConfigured = () => {
    const error = new Error("ABDM integration not configured");
    error.statusCode = 503;
    return error;
};

const requireConfig = () => {
    const config = getAbdmConfig();
    if (!config.configured) throw notConfigured();
    return config;
};

const standardHeaders = (config) => ({
    "Content-Type": "application/json",
    Accept: "application/json",
    "REQUEST-ID": crypto.randomUUID(),
    TIMESTAMP: new Date().toISOString(),
    "X-CM-ID": config.cmId,
});

// fetch with a timeout. Returns { status, ok, body } with body parsed as
// JSON when possible, else as text.
const send = async (config, url, { method = "GET", headers = {}, body } = {}) => {
    let response;

    try {
        response = await fetch(url, {
            method,
            headers: { ...standardHeaders(config), ...headers },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(config.timeoutMs),
        });
    } catch (error) {
        throw new AbdmError(
            error.name === "TimeoutError" ? "ABDM did not respond in time" : "Could not reach ABDM"
        );
    }

    const text = await response.text();
    let parsed = text;

    try {
        parsed = text ? JSON.parse(text) : {};
    } catch {
        // Not JSON (e.g. a PEM certificate); keep the text.
    }

    return { status: response.status, ok: response.ok, body: parsed };
};

const errorCode = (body) =>
    (body && typeof body === "object" && (body.code || body.error?.code || body.errorCode)) || undefined;

const cacheKey = (config) => `${config.gatewayUrl}|${config.clientId}`;

const fetchToken = async (config) => {
    stats.sessionRequests += 1;

    const response = await send(config, `${config.gatewayUrl}${SESSION_PATH}`, {
        method: "POST",
        body: {
            clientId: config.clientId,
            clientSecret: config.clientSecret,
            grantType: "client_credentials",
        },
    });

    if (!response.ok || !response.body?.accessToken) {
        throw new AbdmError("ABDM rejected our gateway credentials", {
            upstreamStatus: response.status,
            code: errorCode(response.body),
            gatewayFault: true,
        });
    }

    const expiresInSeconds = Number(response.body.expiresIn) || 600;

    tokenCache = {
        key: cacheKey(config),
        token: response.body.accessToken,
        expiresAt: Date.now() + expiresInSeconds * 1000,
    };

    return tokenCache.token;
};

// Cached gateway token, refreshed a minute before it expires. Concurrent
// callers share one in-flight request.
const getAccessToken = async () => {
    const config = requireConfig();

    if (
        tokenCache &&
        tokenCache.key === cacheKey(config) &&
        tokenCache.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now()
    ) {
        return tokenCache.token;
    }

    if (!tokenPromise) {
        tokenPromise = fetchToken(config).finally(() => {
            tokenPromise = null;
        });
    }

    return tokenPromise;
};

const invalidateToken = () => {
    tokenCache = null;
};

const toPublicKey = (body) => {
    const raw = typeof body === "string"
        ? body
        : body?.publicKey || body?.certificate || body?.publicCertificate;

    if (!raw || typeof raw !== "string") {
        throw new AbdmError("ABDM public key response was not understood", { gatewayFault: true });
    }

    if (raw.includes("-----BEGIN CERTIFICATE-----")) {
        return new crypto.X509Certificate(raw).publicKey;
    }

    if (raw.includes("-----BEGIN")) {
        return crypto.createPublicKey(raw);
    }

    const der = Buffer.from(raw.replace(/\s+/g, ""), "base64");

    try {
        return crypto.createPublicKey({ key: der, format: "der", type: "spki" });
    } catch {
        return new crypto.X509Certificate(der).publicKey;
    }
};

const getPublicKey = async () => {
    const config = requireConfig();
    const key = `${config.abhaUrl}|${config.environment}`;

    if (keyCache && keyCache.key === key && keyCache.expiresAt > Date.now()) {
        return keyCache.publicKey;
    }

    stats.certificateRequests += 1;

    const token = await getAccessToken();
    const response = await send(config, `${config.abhaUrl}${process.env.ABDM_CERT_PATH || DEFAULT_CERT_PATH}`, {
        headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok) {
        throw new AbdmError("Could not fetch ABDM public key", {
            upstreamStatus: response.status,
            gatewayFault: true,
        });
    }

    keyCache = { key, publicKey: toPublicKey(response.body), expiresAt: Date.now() + PUBLIC_KEY_TTL_MS };

    return keyCache.publicKey;
};

// RSA/ECB/OAEPWithSHA-1AndMGF1Padding, base64.
const encrypt = async (plaintext) => {
    const publicKey = await getPublicKey();

    return crypto
        .publicEncrypt(
            { key: publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha1" },
            Buffer.from(String(plaintext), "utf8")
        )
        .toString("base64");
};

// Calls an ABHA API with the gateway token, retrying once with a fresh token
// if ABDM says it has expired.
const callAbha = async (path, { method = "POST", body, headers = {} } = {}) => {
    const config = requireConfig();

    for (let attempt = 0; attempt < 2; attempt += 1) {
        const token = await getAccessToken();
        const response = await send(config, `${config.abhaUrl}${path}`, {
            method,
            body,
            headers: { Authorization: `Bearer ${token}`, ...headers },
        });

        if (response.status === 401 && attempt === 0) {
            invalidateToken();
            continue;
        }

        if (!response.ok) {
            throw new AbdmError("ABDM request failed", {
                upstreamStatus: response.status,
                code: errorCode(response.body),
            });
        }

        return response.body;
    }

    throw new AbdmError("ABDM rejected our session token", { upstreamStatus: 401, gatewayFault: true });
};

const resetAbdmClientForTests = () => {
    tokenCache = null;
    tokenPromise = null;
    keyCache = null;
    stats.sessionRequests = 0;
    stats.certificateRequests = 0;
};

module.exports = {
    AbdmError,
    getAccessToken,
    invalidateToken,
    getPublicKey,
    encrypt,
    callAbha,
    stats,
    resetAbdmClientForTests,
};
