const mongoose = require("mongoose");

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

        emergencyContact: {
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
        // Set for a dependant (an elderly parent, a child) whose profile a
        // guardian manages. The dependant's own User cannot sign in; the
        // guardian acts for them with the X-Acting-For header.
        managedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
            index: true,
        },

        relationshipToGuardian: {
            type: String,
            trim: true,
            maxlength: 60,
        },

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

const Patient = mongoose.model("Patient", patientSchema);

module.exports = Patient;