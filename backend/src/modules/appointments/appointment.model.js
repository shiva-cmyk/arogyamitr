const mongoose = require("mongoose");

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
    },
    {
        timestamps: true,
    }
);

const Appointment = mongoose.model(
    "Appointment",
    appointmentSchema
);

module.exports = Appointment;