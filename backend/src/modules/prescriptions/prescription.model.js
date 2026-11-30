const mongoose = require("mongoose");

const { encryptFields } = require("../../security/fieldEncryption");

const medicineSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200,
        },

        dosage: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100,
        },

        frequency: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100,
        },

        duration: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100,
        },

        route: {
            type: String,
            trim: true,
            maxlength: 50,
        },

        instructions: {
            type: String,
            trim: true,
            maxlength: 500,
        },

        // Telemedicine Practice Guidelines 2020 drug list, chosen by the
        // doctor. Enforced for video consultations (telemedicine.rules.js).
        drugList: {
            type: String,
            enum: ["O", "A", "B", "PROHIBITED"],
            default: "O",
        },
    },
    {
        _id: true,
    }
);

const prescriptionSchema = new mongoose.Schema(
    {
        appointmentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Appointment",
            required: true,
            unique: true,
            index: true,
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

        hospitalId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Hospital",
            required: true,
            index: true,
        },

        diagnosis: {
            type: String,
            required: true,
            trim: true,
            maxlength: 1000,
        },

        clinicalNotes: {
            type: String,
            trim: true,
            maxlength: 2000,
        },

        medicines: {
            type: [medicineSchema],
            required: true,
            validate: {
                validator: (medicines) =>
                    Array.isArray(medicines) && medicines.length > 0,
                message: "At least one medicine is required",
            },
        },

        generalInstructions: {
            type: String,
            trim: true,
            maxlength: 2000,
        },

        prescriptionDate: {
            type: Date,
            required: true,
            default: Date.now,
        },

        status: {
            type: String,
            enum: ["ACTIVE", "COMPLETED", "CANCELLED"],
            default: "ACTIVE",
            index: true,
        },
    },
    {
        timestamps: true,
    }
);

// Encrypted at rest (docs/SECURITY.md). Never query or sort on these.
encryptFields(prescriptionSchema, "prescription", ["clinicalNotes"]);

const Prescription = mongoose.model(
    "Prescription",
    prescriptionSchema
);

module.exports = Prescription;