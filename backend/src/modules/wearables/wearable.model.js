const mongoose = require("mongoose");

const { encryptFields } = require("../../security/fieldEncryption");

const PROVIDERS = ["WITHINGS", "TERRA"];

// PENDING  - authorisation started, not yet confirmed by both the provider
//            and this browser (Terra: auth webhook + return to our callback)
// ACTIVE   - data flows
// ERROR    - the provider refused our tokens; the patient must reconnect
// REVOKED  - the patient removed access at the provider
const STATUSES = ["PENDING", "ACTIVE", "ERROR", "REVOKED"];

// A patient's link to a cloud wearable account (DECISIONS D18). Tokens are
// encrypted at rest and never selected unless asked for (`+accessToken`).
const wearableConnectionSchema = new mongoose.Schema(
    {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
        patientId: { type: mongoose.Schema.Types.ObjectId, ref: "Patient", required: true },
        provider: { type: String, enum: PROVIDERS, required: true },

        // Withings userid / Terra user_id.
        providerUserId: { type: String, maxlength: 100 },
        // The device brand behind an aggregator, e.g. "GARMIN" via Terra.
        sourceName: { type: String, maxlength: 60 },

        status: { type: String, enum: STATUSES, default: "PENDING" },

        accessToken: { type: String, select: false },
        refreshToken: { type: String, select: false },
        tokenExpiresAt: Date,
        scope: { type: String, maxlength: 200 },

        // Terra: random reference_id sent to the widget, matched in the auth
        // webhook. Not a credential.
        reference: { type: String, select: false, maxlength: 100 },
        providerAuthorizedAt: Date,
        browserConfirmedAt: Date,
        pendingExpiresAt: Date,

        // Withings notification categories (appli) we subscribed to.
        subscriptions: { type: [Number], default: undefined },

        lastSyncAt: Date,
        lastWebhookAt: Date,
        // Short machine code only (e.g. "reauthorize", "provider_error").
        lastSyncError: { type: String, maxlength: 60 },
        readingsCount: { type: Number, default: 0 },

        // Prevents two syncs of one connection at once (several instances).
        syncLockUntil: Date,
    },
    { timestamps: true }
);

// One account at a provider belongs to one patient.
wearableConnectionSchema.index(
    { provider: 1, providerUserId: 1 },
    { unique: true, partialFilterExpression: { providerUserId: { $type: "string" } } }
);
wearableConnectionSchema.index({ provider: 1, status: 1, lastSyncAt: 1 });
wearableConnectionSchema.index(
    { reference: 1 },
    { unique: true, partialFilterExpression: { reference: { $type: "string" } } }
);

encryptFields(wearableConnectionSchema, "wearableConnection", ["accessToken", "refreshToken"]);

// OAuth `state`: random, single use, 10 minutes, bound to the user who
// started the flow and to their browser (hash of an httpOnly cookie).
const oauthStateSchema = new mongoose.Schema(
    {
        stateHash: { type: String, required: true, unique: true },
        browserHash: { type: String, required: true },
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        patientId: { type: mongoose.Schema.Types.ObjectId, ref: "Patient", required: true },
        provider: { type: String, enum: PROVIDERS, required: true },
        connectionId: { type: mongoose.Schema.Types.ObjectId, ref: "WearableConnection" },
        expiresAt: { type: Date, required: true },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
);

// Expired states are removed by MongoDB; the code also checks expiresAt,
// since the TTL monitor runs only once a minute.
oauthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = {
    PROVIDERS,
    STATUSES,
    WearableConnection: mongoose.model("WearableConnection", wearableConnectionSchema),
    OAuthState: mongoose.model("WearableOAuthState", oauthStateSchema),
};
