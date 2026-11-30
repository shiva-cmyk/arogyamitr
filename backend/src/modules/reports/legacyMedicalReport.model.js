const mongoose = require("mongoose");

const medicalReportSchema = new mongoose.Schema(
    {
        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
            index: true,
        },

        reportType: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100,
        },

        reportName: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200,
        },

        fileUrl: {
            type: String,
            required: true,
            trim: true,
        },

        extractedText: {
            type: String,
            trim: true,
            maxlength: 50000,
        },

        analysisStatus: {
            type: String,
            enum: [
                "PENDING",
                "PROCESSING",
                "COMPLETED",
                "FAILED",
            ],
            default: "PENDING",
            index: true,
        },

        prediction: {
            type: String,
            enum: ["NORMAL", "ABNORMAL", "NOT_AVAILABLE"],
            default: "NOT_AVAILABLE",
        },

        predictionConfidence: {
            type: Number,
            min: 0,
            max: 1,
        },

        aiExplanation: {
            type: String,
            trim: true,
            maxlength: 10000,
        },

        recommendations: {
            type: [String],
            default: [],
        },

        analyzedAt: {
            type: Date,
        },

        errorMessage: {
            type: String,
            trim: true,
            maxlength: 1000,
        },
    },
    {
        timestamps: true,
    }
);

const MedicalReport = mongoose.model(
    "MedicalReport",
    medicalReportSchema
);

module.exports = MedicalReport;