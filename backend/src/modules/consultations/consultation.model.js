const mongoose = require("mongoose");

const { encryptFields } = require("../../security/fieldEncryption");

// One record per VIDEO appointment: who joined when, the guideline
// checkpoints (patient consent, identity confirmation) and the doctor's
// notes. Part of the medical record; never deleted.
const participantSessionSchema = new mongoose.Schema(
    {
        role: {
            type: String,
            enum: ["PATIENT", "DOCTOR"],
            required: true,
        },
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        joinedAt: {
            type: Date,
            required: true,
        },
        leftAt: {
            type: Date,
            default: null,
        },
    },
    { _id: false }
);

const consultationSchema = new mongoose.Schema(
    {
        appointmentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Appointment",
            required: true,
            unique: true,
        },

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

        // First time each side entered the room.
        patientJoinedAt: { type: Date, default: null },
        doctorJoinedAt: { type: Date, default: null },

        // First moment both were in the room; the last moment the room
        // dropped below two people. durationSeconds = endedAt - startedAt.
        startedAt: { type: Date, default: null },
        endedAt: { type: Date, default: null },
        durationSeconds: { type: Number, default: null },

        // Every join/leave, for the audit trail.
        participants: {
            type: [participantSessionSchema],
            default: [],
        },

        // Telemedicine Practice Guidelines 2020: the patient's consent to a
        // video consultation, given before joining.
        patientConsentRecordedAt: { type: Date, default: null },

        // The doctor confirmed the patient's identity on the call.
        patientIdentityConfirmedAt: { type: Date, default: null },

        doctorNotes: {
            type: String,
            trim: true,
            maxlength: 2000,
        },
    },
    { timestamps: true }
);

// Free-text clinical content, encrypted at rest (see docs/SECURITY.md).
encryptFields(consultationSchema, "consultation", ["doctorNotes"]);

module.exports = mongoose.model("Consultation", consultationSchema);
