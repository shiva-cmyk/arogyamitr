const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            minlength: 2,
            maxlength: 100,
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        password: {
            type: String,
            required: true,
            minlength: 8,
        },

        role: {
            type: String,
            // ADMIN accounts cannot self-register; see scripts/createAdmin.js.
            enum: ["PATIENT", "DOCTOR", "HOSPITAL", "ADMIN"],
            default: "PATIENT",
        },

        phone: {
            type: String,
            trim: true,
        },

        isActive: {
            type: Boolean,
            default: true,
        },

        // Bumped on password change/reset; sessions and refresh tokens issued
        // under an older version stop working.
        tokenVersion: {
            type: Number,
            default: 0,
        },

        passwordChangedAt: {
            type: Date,
            default: null,
        },

        // DPDP: when this person accepted which version of the privacy
        // notice (see src/config/privacy.js).
        consentToTermsAt: {
            type: Date,
            default: null,
        },

        privacyNoticeVersion: {
            type: String,
            default: null,
        },

        // Set when the account is erased (personal data removed, see
        // modules/privacy). The record remains so retained clinical records
        // keep a valid, anonymous reference.
        deletedAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

const User = mongoose.model("User", userSchema);

module.exports = User;