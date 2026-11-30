// Provider adapters for cloud wearable accounts (DECISIONS D18).
//
// Every adapter exports:
//   id            "WITHINGS" | "TERRA" (stored on the connection)
//   slug          used in URLs (/api/wearables/:slug/...)
//   name          display name
//   kind          "oauth"  - we hold the tokens and pull data
//                            (authorizationUrl, exchangeCode, refreshTokens,
//                             fetchReadings, subscribe/unsubscribe,
//                             parseNotification)
//                 "widget" - an aggregator holds the tokens and pushes
//                            signed webhooks (createWidgetSession,
//                            verifySignature, mapDataEvent, deauthenticate)
//   isConfigured  true only when its env variables are set; otherwise the
//                 API answers 503 and the web app shows "Available soon".
// Mapping functions are pure and return readings in the shape accepted by
// vital.service ingestForPatient (with a stable externalId).
const withings = require("./withings");
const terra = require("./terra");

const ADAPTERS = [withings, terra];

const bySlug = (slug) => ADAPTERS.find((adapter) => adapter.slug === String(slug).toLowerCase()) || null;
const byId = (id) => ADAPTERS.find((adapter) => adapter.id === id) || null;

module.exports = {
    ADAPTERS,
    bySlug,
    byId,
};
