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

        // ABHA (Ayushman Bharat Health Account). Server-owned: changed only
        // through /api/abdm. `verified` is true only after the ABDM OTP flow
        // and the patient's confirmation; manual entries stay unverified and
        // are never exported or shared as the patient's health ID.
        abha: {
            // 14 digits, stored as XX-XXXX-XXXX-XXXX.
            number: { type: String, trim: true },
            // e.g. name@abdm (production) or name@sbx (sandbox).
            address: { type: String, trim: true, lowercase: true },
            verified: { type: Boolean, default: false },
            verifiedAt: { type: Date, default: null },
            linkedVia: {
                type: String,
                enum: ["ABDM_OTP_AADHAAR", "ABDM_OTP_MOBILE", "MANUAL"],
            },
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

// One verified ABHA number belongs to one patient account.
patientSchema.index(
    { "abha.number": 1 },
    {
        unique: true,
        partialFilterExpression: {
            "abha.verified": true,
            "abha.number": { $type: "string" },
        },
        name: "unique_verified_abha_number",
    }
);

const Patient = mongoose.model("Patient", patientSchema);

module.exports = Patient;