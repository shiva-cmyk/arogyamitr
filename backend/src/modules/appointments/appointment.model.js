const mongoose = require("mongoose");

const { encryptFields } = require("../../security/fieldEncryption");

const appointmentSchema = new mongoose.Schema(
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

        hospitalId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Hospital",
            required: true,
            index: true,
        },

        appointmentDate: {
            type: Date,
            required: true,
            index: true,
        },

        // How the consultation happens. VIDEO appointments get a
        // consultation room (see modules/consultations).
        mode: {
            type: String,
            enum: ["IN_PERSON", "VIDEO"],
            default: "IN_PERSON",
        },

        // Slot length at booking time, so the video window stays stable if
        // the doctor later changes their slot duration.
        durationMinutes: {
            type: Number,
            min: 5,
            max: 240,
        },

        reason: {
            type: String,
            required: true,
            trim: true,
            maxlength: 500,
        },

        notes: {
            type: String,
            trim: true,
            maxlength: 1000,
        },

        status: {
            type: String,
            enum: [
                "PENDING",
                "CONFIRMED",
                "COMPLETED",
                "CANCELLED",
                "REJECTED",
            ],
            default: "PENDING",
            index: true,
        },

        cancelledBy: {
            type: String,
            enum: ["PATIENT", "DOCTOR", "HOSPITAL"],
        },

        cancellationReason: {
            type: String,
            trim: true,
            maxlength: 500,
        },

        doctorNotes: {
            type: String,
            trim: true,
            maxlength: 1000,
        },

        // When the doctor marked it COMPLETED. Messaging stays open for
        // seven days after this.
        completedAt: {
            type: Date,
            default: null,
        },

        // True while the appointment occupies its slot (PENDING/CONFIRMED/
        // COMPLETED). Cancelling or rejecting frees the slot for rebooking.
        isSlotHeld: {
            type: Boolean,
            default: true,
        },

        reminder24hSentAt: {
            type: Date,
            default: null,
        },

        reminder1hSentAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

// The database itself refuses a second booking of the same slot, even when
// two patients submit at the same instant.
appointmentSchema.index(
    { doctorId: 1, appointmentDate: 1 },
    {
        unique: true,
        partialFilterExpression: { isSlotHeld: true },
        name: "unique_held_slot",
    }
);

// Encrypted at rest (docs/SECURITY.md). Never query or sort on these.
encryptFields(appointmentSchema, "appointment", ["notes", "doctorNotes"]);

const Appointment = mongoose.model(
    "Appointment",
    appointmentSchema
);

module.exports = Appointment;