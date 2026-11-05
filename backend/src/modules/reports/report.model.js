const mongoose = require("mongoose");

const { encryptFields } = require("../../security/fieldEncryption");

const reportSchema = new mongoose.Schema(
    {
        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
            index: true,
        },

        uploadedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        reportType: {
            type: String,
            enum: [
                "BLOOD_TEST",
                "URINE_TEST",
                "X_RAY",
                "MRI",
                "CT_SCAN",
                "ULTRASOUND",
                "ECG",
                "PRESCRIPTION",
                "DISCHARGE_SUMMARY",
                "OTHER",
            ],
            required: true,
        },

        title: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200,
        },

        description: {
            type: String,
            trim: true,
            maxlength: 1000,
        },

        reportDate: {
            type: Date,
            required: true,
        },

        // External link for LINK reports; for UPLOAD reports this is the
        // authenticated download path, /api/reports/:id/file.
        fileUrl: {
            type: String,
            required: true,
            trim: true,
        },

        source: {
            type: String,
            enum: ["LINK", "UPLOAD"],
            default: "LINK",
        },

        // Server-side location of an uploaded file. Never sent to clients.
        storageKey: {
            type: String,
            select: false,
        },

        // SHA-256 of the uploaded bytes, for integrity and de-duplication.
        checksum: {
            type: String,
        },

        // AI analysis (replaces the separate MedicalReport model, D3).
        analysis: {
            status: {
                type: String,
                enum: ["NOT_REQUESTED", "PENDING", "PROCESSING", "COMPLETED", "FAILED"],
                default: "NOT_REQUESTED",
            },
            extractedText: {
                type: String,
                maxlength: 50000,
            },
            source: {
                type: String,
                enum: ["TEXT", "VISION"],
            },
            labResults: [
                {
                    _id: false,
                    name: String,
                    // Canonical test code (e.g. "hba1c") for trends.
                    code: String,
                    displayName: String,
                    value: Number,
                    valueText: String,
                    unit: String,
                    referenceMin: Number,
                    referenceMax: Number,
                    referenceText: String,
                    // False when the value couldn't be found in the
                    // document text; such values are never flagged.
                    verifiedInSource: { type: Boolean, default: true },
                    flag: {
                        type: String,
                        enum: ["LOW", "HIGH", "WITHIN_RANGE", "NOT_EVALUATED"],
                    },
                    // Values the patient has checked against the document.
                    confirmedByPatient: { type: Boolean, default: false },
                },
            ],
            summary: {
                type: String,
                maxlength: 10000,
            },
            explanation: {
                type: String,
                maxlength: 10000,
            },
            warnings: [String],
            requestedAt: Date,
            errorMessage: {
                type: String,
                maxlength: 1000,
            },
            analyzedAt: Date,
        },

        // Set when migrated from the legacy MedicalReport collection.
        legacyMedicalReportId: {
            type: mongoose.Schema.Types.ObjectId,
            default: undefined,
            index: { unique: true, sparse: true },
        },

        fileName: {
            type: String,
            trim: true,
            maxlength: 255,
        },

        fileType: {
            type: String,
            trim: true,
            maxlength: 100,
        },

        fileSize: {
            type: Number,
            min: 0,
        },

        doctorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Doctor",
        },

        hospitalId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Hospital",
        },

        notes: {
            type: String,
            trim: true,
            maxlength: 1000,
        },
    },
    {
        timestamps: true,
        // `select: false` only covers queries; this also keeps the storage
        // location out of documents returned by create() or save().
        toJSON: {
            transform: (doc, ret) => {
                delete ret.storageKey;
                return ret;
            },
        },
    }
);

// Encrypted at rest (docs/SECURITY.md). Never query or sort on these.
encryptFields(reportSchema, "report", ["analysis.extractedText"]);

const Report = mongoose.model("Report", reportSchema);

module.exports = Report;