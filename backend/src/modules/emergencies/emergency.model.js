const mongoose = require("mongoose");

const emergencySchema = new mongoose.Schema(
    {
        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
            index: true,
        },

        patientLocation: {
            type: {
                type: String,
                enum: ["Point"],
                required: true,
                default: "Point",
            },

            coordinates: {
                type: [Number],
                required: true,
            },
        },

        emergencyType: {
            type: String,
            enum: [
                "MEDICAL",
                "ACCIDENT",
                "CARDIAC",
                "BREATHING",
                "UNCONSCIOUS",
                "OTHER",
            ],
            default: "MEDICAL",
        },

        description: {
            type: String,
            trim: true,
            maxlength: 1000,
        },

        status: {
            type: String,
            enum: [
                "REQUESTED",
                "HOSPITAL_ACCEPTED",
                "AMBULANCE_ASSIGNED",
                "AMBULANCE_DISPATCHED",
                "ARRIVING",
                "PATIENT_PICKED_UP",
                "HOSPITAL_ARRIVED",
                "COMPLETED",
                "CANCELLED",
            ],
            default: "REQUESTED",
            index: true,
        },

        hospitalId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Hospital",
            default: null,
        },

        ambulanceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Ambulance",
            default: null,
        },

        hospitalAcceptedAt: {
            type: Date,
            default: null,
        },

        ambulanceAssignedAt: {
            type: Date,
            default: null,
        },

        completedAt: {
            type: Date,
            default: null,
        },

        cancelledAt: {
            type: Date,
            default: null,
        },

        cancellationReason: {
            type: String,
            trim: true,
            maxlength: 500,
        },
    },
    {
        timestamps: true,
    }
);

// Required for MongoDB geospatial queries
emergencySchema.index({
    patientLocation: "2dsphere",
});

module.exports = mongoose.model("Emergency", emergencySchema);