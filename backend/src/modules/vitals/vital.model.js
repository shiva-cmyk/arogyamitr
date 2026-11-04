const mongoose = require("mongoose");

// Supported measurements and their canonical units.
const VITAL_TYPES = {
    HEART_RATE: { unit: "bpm", min: 20, max: 250 },
    RESTING_HEART_RATE: { unit: "bpm", min: 20, max: 200 },
    SPO2: { unit: "%", min: 50, max: 100 },
    BLOOD_PRESSURE: { unit: "mmHg" },
    TEMPERATURE: { unit: "°C", min: 30, max: 45 },
    RESPIRATORY_RATE: { unit: "breaths/min", min: 4, max: 70 },
    HRV: { unit: "ms", min: 1, max: 300 },
    STEPS: { unit: "steps", min: 0, max: 100000 },
    SLEEP: { unit: "min", min: 0, max: 1440 },
    WEIGHT: { unit: "kg", min: 1, max: 400 },
    BLOOD_GLUCOSE: { unit: "mg/dL", min: 20, max: 700 },
};

// Where a reading came from. Consumer wearables are not clinical-grade
// and the UI must say so (DECISIONS D1, roadmap principle 5).
const SOURCE_KINDS = ["WEARABLE", "CLINICAL_DEVICE", "MANUAL", "LAB"];

const vitalSchema = new mongoose.Schema(
    {
        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
        },

        type: {
            type: String,
            enum: Object.keys(VITAL_TYPES),
            required: true,
        },

        // Single value; blood pressure uses systolic/diastolic instead.
        value: Number,
        systolic: Number,
        diastolic: Number,

        unit: {
            type: String,
            required: true,
        },

        measuredAt: {
            type: Date,
            required: true,
        },

        source: {
            kind: { type: String, enum: SOURCE_KINDS, required: true },
            // e.g. "HEALTH_CONNECT", "HEALTHKIT", "Omron BP7000"
            app: { type: String, maxlength: 60 },
            device: { type: String, maxlength: 120 },
        },

        // Client-supplied id (e.g. Health Connect record id) so re-syncing
        // the same reading never creates duplicates.
        externalId: {
            type: String,
            maxlength: 200,
        },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

vitalSchema.index({ patientId: 1, type: 1, measuredAt: -1 });
vitalSchema.index(
    { patientId: 1, externalId: 1 },
    { unique: true, partialFilterExpression: { externalId: { $type: "string" } } }
);

// Thresholds that raise an alert for one patient and measurement type.
// Created by a doctor (with VITALS consent) or from platform defaults.
const alertRuleSchema = new mongoose.Schema(
    {
        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
        },

        type: {
            type: String,
            enum: Object.keys(VITAL_TYPES),
            required: true,
        },

        // For BLOOD_PRESSURE these apply to systolic; diastolic has its own.
        min: Number,
        max: Number,
        diastolicMax: Number,

        severity: {
            type: String,
            enum: ["WARNING", "CRITICAL"],
            default: "WARNING",
        },

        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
        },

        note: {
            type: String,
            maxlength: 300,
        },
    },
    {
        timestamps: true,
    }
);

alertRuleSchema.index({ patientId: 1, type: 1 }, { unique: true });

const vitalAlertSchema = new mongoose.Schema(
    {
        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
        },

        vitalId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Vital",
        },

        type: String,
        reading: String,
        measuredAt: Date,
        message: String,

        severity: {
            type: String,
            enum: ["WARNING", "CRITICAL"],
        },

        ruleSource: {
            type: String,
            enum: ["DOCTOR", "DEFAULT"],
        },

        status: {
            type: String,
            enum: ["OPEN", "ACKNOWLEDGED"],
            default: "OPEN",
        },

        acknowledgedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
        },

        acknowledgedAt: Date,

        acknowledgementNote: {
            type: String,
            maxlength: 500,
        },
    },
    {
        timestamps: true,
    }
);

vitalAlertSchema.index({ patientId: 1, status: 1, createdAt: -1 });

module.exports = {
    VITAL_TYPES,
    SOURCE_KINDS,
    Vital: mongoose.model("Vital", vitalSchema),
    AlertRule: mongoose.model("AlertRule", alertRuleSchema),
    VitalAlert: mongoose.model("VitalAlert", vitalAlertSchema),
};
