const mongoose = require("mongoose");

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

        fileUrl: {
            type: String,
            required: true,
            trim: true,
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
    }
);

const Report = mongoose.model("Report", reportSchema);

module.exports = Report;