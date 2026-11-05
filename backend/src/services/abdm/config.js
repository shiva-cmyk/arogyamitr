// ABDM settings, read from the environment on every call so tests (and a
// config reload) see changes without restarting.
//
//   ABDM_ENV            sandbox | production. Unset = integration off.
//   ABDM_CLIENT_ID      Gateway client id issued by NHA.
//   ABDM_CLIENT_SECRET  Gateway client secret issued by NHA.
//   ABDM_BASE_URL       Optional. One base URL for every ABDM call (gateway
//                       and ABHA). Used by tests' fake gateway and for a
//                       local proxy.
//   ABDM_GATEWAY_URL    Optional override for the gateway host only.
//   ABDM_ABHA_URL       Optional override for the ABHA host only.
//   ABDM_CM_ID          Optional X-CM-ID override (default sbx / abdm).
//   ABDM_TIMEOUT_MS     Optional per-request timeout (default 15000).
//
// Hosts and X-CM-ID values (checked Nov 2026; sources in
// docs/ABDM_INTEGRATION.md): sandbox gateway https://dev.abdm.gov.in,
// sandbox ABHA https://abhasbx.abdm.gov.in, X-CM-ID "sbx" in sandbox and
// "abdm" in production. The production hosts below follow ABDM's naming
// (live.abdm.gov.in, abha.abdm.gov.in) but are [UNVERIFIED]; NHA confirms
// them with production credentials.
const ENVIRONMENTS = {
    sandbox: {
        gatewayUrl: "https://dev.abdm.gov.in",
        abhaUrl: "https://abhasbx.abdm.gov.in",
        cmId: "sbx",
    },
    production: {
        gatewayUrl: "https://live.abdm.gov.in",
        abhaUrl: "https://abha.abdm.gov.in",
        cmId: "abdm",
    },
};

const trimSlash = (url) => String(url).replace(/\/+$/, "");

const getAbdmConfig = () => {
    const environment = process.env.ABDM_ENV;
    const defaults = ENVIRONMENTS[environment];
    const clientId = process.env.ABDM_CLIENT_ID;
    const clientSecret = process.env.ABDM_CLIENT_SECRET;

    if (!defaults || !clientId || !clientSecret) {
        return { configured: false, environment: defaults ? environment : null };
    }

    const base = process.env.ABDM_BASE_URL;

    return {
        configured: true,
        environment,
        clientId,
        clientSecret,
        gatewayUrl: trimSlash(process.env.ABDM_GATEWAY_URL || base || defaults.gatewayUrl),
        abhaUrl: trimSlash(process.env.ABDM_ABHA_URL || base || defaults.abhaUrl),
        cmId: process.env.ABDM_CM_ID || defaults.cmId,
        timeoutMs: Number(process.env.ABDM_TIMEOUT_MS) || 15000,
        // ABHA addresses end in @sbx in the sandbox and @abdm in production.
        abhaAddressSuffix: environment === "sandbox" ? "@sbx" : "@abdm",
    };
};

module.exports = {
    getAbdmConfig,
};
