const mongoose = require("mongoose");

// Failed sign-ins per email (hashed), for per-account lockout. Keyed by the
// email rather than the user, so unknown emails behave exactly like real
// ones and lockout can't be used to discover who has an account.
const loginThrottleSchema = new mongoose.Schema({
    key: {
        type: String,
        required: true,
        unique: true,
    },

    failures: {
        type: Number,
        default: 0,
    },

    lockedUntil: {
        type: Date,
        default: null,
    },

    // Housekeeping: MongoDB removes the record a day after the last failure.
    expiresAt: {
        type: Date,
        required: true,
        index: { expireAfterSeconds: 0 },
    },
});

// Single-use password reset tokens. Only a SHA-256 of the token is stored.
const passwordResetSchema = new mongoose.Schema(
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
            unique: true,
        },

        expiresAt: {
            type: Date,
            required: true,
        },

        usedAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

// Removed a day after expiry.
passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 3600 });

module.exports = {
    LoginThrottle: mongoose.model("LoginThrottle", loginThrottleSchema),
    PasswordReset: mongoose.model("PasswordReset", passwordResetSchema),
};
