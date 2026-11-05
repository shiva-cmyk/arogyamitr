const mongoose = require("mongoose");

const { encryptFields } = require("../../security/fieldEncryption");

const patientSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true,
            index: true,
        },

        dateOfBirth: {
            type: Date,
        },

        gender: {
            type: String,
            enum: ["MALE", "FEMALE", "OTHER"],
        },

        bloodGroup: {
            type: String,
            enum: [
                "A+",
                "A-",
                "B+",
                "B-",
                "AB+",
                "AB-",
                "O+",
                "O-",
            ],
        },

        height: {
            type: Number,
            min: 0,
        },

        weight: {
            type: Number,
            min: 0,
        },

        address: {
            street: {
                type: String,
                trim: true,
            },
            city: {
                type: String,
                trim: true,
            },
            state: {
                type: String,
                trim: true,
            },
            postalCode: {
                type: String,
                trim: true,
            },
            country: {
                type: String,
                trim: true,
                default: "India",
            },
        },

        // A sub-schema (not a plain nested object) so that reading
        // `patient.emergencyContact` on its own still decrypts the phone.
        emergencyContact: new mongoose.Schema(
            {
                name: {
                    type: String,
                    trim: true,
                },
                relationship: {
                    type: String,
                    trim: true,
                },
                phone: {
                    type: String,
                    trim: true,
                },
            },
            { _id: false }
        ),

        allergies: [
            {
                type: String,
                trim: true,
            },
        ],

        medicalHistory: [
            {
                condition: {
                    type: String,
                    trim: true,
                },
                diagnosedDate: {
                    type: Date,
                },
                notes: {
                    type: String,
                    trim: true,
                },
            },
        ],

        // Consent to send report content to the external AI provider
        // (DECISIONS D5). Server-owned: changed only via /ai-consent.
        aiConsent: {
            // Redacted text from text-based PDFs.
            text: { type: Boolean, default: false },
            // Scans and photos, which cannot be redacted.
            images: { type: Boolean, default: false },
            updatedAt: { type: Date, default: null },
        },
    },
    {
        timestamps: true,
    }
);

// Encrypted at rest (docs/SECURITY.md). Never query or sort on these.
encryptFields(patientSchema, "patient", [
    "allergies",
    "medicalHistory.condition",
    "medicalHistory.notes",
    "emergencyContact.phone",
]);

const Patient = mongoose.model("Patient", patientSchema);

module.exports = Patient;