const mongoose = require("mongoose");

// What a caregiver may see or be told about the person they care for.
const CAREGIVER_SCOPES = [
    "VIEW_VITALS",
    "VIEW_ALERTS",
    "VIEW_MEDICATIONS",
    "VIEW_APPOINTMENTS",
    "RECEIVE_SOS",
];

const MAX_DURATION_DAYS = 3650;

// A patient's invitation to a family member or friend, which becomes an
// active link once the invitee accepts. Mirrors a consent grant (D7):
// named scopes, optional expiry, revocable at any time.
const caregiverLinkSchema = new mongoose.Schema(
    {
        // The person being cared for, and their account (the inviter).
        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
        },

        patientUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        // Invitations are addressed to an email, so inviting never reveals
        // whether that person already has an account. The caregiver's user
        // is recorded when they accept.
        inviteeEmail: {
            type: String,
            required: true,
            lowercase: true,
            trim: true,
            maxlength: 200,
        },

        caregiverUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },

        relationship: {
            type: String,
            trim: true,
            maxlength: 60,
            default: "Family",
        },

        scopes: {
            type: [{ type: String, enum: CAREGIVER_SCOPES }],
            validate: {
                validator: (scopes) => scopes.length > 0,
                message: "At least one scope is required",
            },
        },

        status: {
            type: String,
            enum: ["PENDING", "ACTIVE", "DECLINED", "REVOKED"],
            default: "PENDING",
        },

        // Applied from acceptance; null = until revoked.
        durationDays: { type: Number, default: null },
        expiresAt: { type: Date, default: null },

        acceptedAt: { type: Date, default: null },
        declinedAt: { type: Date, default: null },
        revokedAt: { type: Date, default: null },
        revokedBy: { type: String, enum: ["PATIENT", "CAREGIVER", null], default: null },
    },
    {
        timestamps: true,
    }
);

caregiverLinkSchema.index({ patientId: 1, status: 1 });
caregiverLinkSchema.index({ caregiverUserId: 1, status: 1 });
caregiverLinkSchema.index({ inviteeEmail: 1, status: 1 });

// One row per caregiver alert that must go out once only (an SOS step, a
// day with missed doses). The unique key makes the claim atomic across
// server instances.
const caregiverAlertSchema = new mongoose.Schema(
    {
        key: { type: String, required: true, unique: true },
        patientId: { type: mongoose.Schema.Types.ObjectId, ref: "Patient" },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

module.exports = {
    CAREGIVER_SCOPES,
    MAX_DURATION_DAYS,
    CaregiverLink: mongoose.model("CaregiverLink", caregiverLinkSchema),
    CaregiverAlert: mongoose.model("CaregiverAlert", caregiverAlertSchema),
};
