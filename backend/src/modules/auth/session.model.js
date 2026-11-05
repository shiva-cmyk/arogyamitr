const mongoose = require("mongoose");

// One signed-in device ("refresh token family"). The refresh token is
// "<sessionId>.<secret>"; only a SHA-256 of the current secret is stored.
// Each refresh rotates the secret; a rotated secret presented again means
// the token was copied, so the whole session is revoked (reuse detection).
const sessionSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },

        tokenHash: {
            type: String,
            required: true,
        },

        // Recently rotated hashes, newest last (capped), to detect reuse.
        previousTokens: [
            {
                _id: false,
                hash: String,
                rotatedAt: Date,
            },
        ],

        // User.tokenVersion when the session was created.
        tokenVersion: {
            type: Number,
            default: 0,
        },

        // "web" (httpOnly cookie) or "mobile" (token in the response body).
        client: {
            type: String,
            enum: ["web", "mobile"],
            default: "web",
        },

        userAgent: {
            type: String,
            maxlength: 300,
        },

        ip: String,

        lastUsedAt: {
            type: Date,
            default: Date.now,
        },

        // Sliding idle expiry, capped by absoluteExpiresAt.
        expiresAt: {
            type: Date,
            required: true,
        },

        absoluteExpiresAt: {
            type: Date,
            required: true,
        },

        revokedAt: {
            type: Date,
            default: null,
        },

        revokedReason: {
            type: String,
            enum: [
                "LOGOUT",
                "LOGOUT_ALL",
                "REVOKED_BY_USER",
                "PASSWORD_CHANGED",
                "PASSWORD_RESET",
                "REUSE_DETECTED",
                "ACCOUNT_ERASED",
            ],
        },
    },
    {
        timestamps: true,
    }
);

sessionSchema.index({ userId: 1, revokedAt: 1 });

// MongoDB deletes sessions 30 days after they expire (kept briefly so
// reuse of an expired family is still recognised and investigated).
sessionSchema.index(
    { absoluteExpiresAt: 1 },
    { expireAfterSeconds: 30 * 24 * 3600 }
);

module.exports = mongoose.model("Session", sessionSchema);
