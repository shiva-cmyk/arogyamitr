const mongoose = require("mongoose");

const SCOPES = [
    "PROFILE",
    "REPORTS",
    "PRESCRIPTIONS",
    "APPOINTMENTS",
    "VITALS",
];

// A patient's permission for one doctor to read named parts of their record
// until it expires or is revoked.
const accessGrantSchema = new mongoose.Schema(
    {
        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
            index: true,
        },

        doctorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Doctor",
            required: true,
            index: true,
        },

        scopes: {
            type: [{ type: String, enum: SCOPES }],
            validate: {
                validator: (scopes) => scopes.length > 0,
                message: "At least one scope is required",
            },
        },

        purpose: {
            type: String,
            trim: true,
            maxlength: 300,
            default: "Consultation and treatment",
        },

        status: {
            type: String,
            enum: ["ACTIVE", "REVOKED"],
            default: "ACTIVE",
            index: true,
        },

        expiresAt: {
            type: Date,
            required: true,
        },

        revokedAt: {
            type: Date,
            default: null,
        },

        // How the grant was given, for the patient's own records.
        createdVia: {
            type: String,
            enum: ["PATIENT", "APPOINTMENT"],
            default: "PATIENT",
        },

        appointmentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Appointment",
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

accessGrantSchema.index({ doctorId: 1, patientId: 1, status: 1 });

// Every read of a patient's record by someone other than the patient.
const accessLogSchema = new mongoose.Schema(
    {
        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
        },

        actorUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        actorRole: {
            type: String,
            required: true,
        },

        doctorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Doctor",
            default: null,
        },

        grantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AccessGrant",
            default: null,
        },

        // Set when actorRole is CAREGIVER (modules/caregivers).
        caregiverLinkId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "CaregiverLink",
            default: null,
        },

        scopes: [String],

        action: {
            type: String,
            default: "VIEW",
        },

        ip: String,
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

accessLogSchema.index({ patientId: 1, createdAt: -1 });

const AccessGrant = mongoose.model("AccessGrant", accessGrantSchema);
const AccessLog = mongoose.model("AccessLog", accessLogSchema);

module.exports = {
    SCOPES,
    AccessGrant,
    AccessLog,
};
