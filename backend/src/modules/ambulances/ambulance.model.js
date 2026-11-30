const mongoose = require("mongoose");

const ambulanceSchema = new mongoose.Schema(
    {
        hospitalId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Hospital",
            required: true,
            index: true,
        },

        vehicleNumber: {
            type: String,
            required: true,
            trim: true,
            uppercase: true,
            unique: true,
        },

        driverName: {
            type: String,
            required: true,
            trim: true,
        },

        driverPhone: {
            type: String,
            required: true,
            trim: true,
        },

        status: {
            type: String,
            enum: [
                "AVAILABLE",
                "ASSIGNED",
                "ON_TRIP",
                "OFFLINE",
            ],
            default: "AVAILABLE",
            index: true,
        },

        currentLocation: {
            type: {
                type: String,
                enum: ["Point"],
                default: "Point",
            },

            coordinates: {
                type: [Number],
                default: [0, 0],
            },
        },

        assignedEmergencyId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Emergency",
            default: null,
        },

        // The DRIVER account that crews this ambulance (created by the
        // hospital). Its holder can see and advance only this ambulance's
        // current emergency, and post its GPS.
        driverUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
            index: true,
        },
    },
    {
        timestamps: true,
    }
);

ambulanceSchema.index({
    currentLocation: "2dsphere",
});

module.exports = mongoose.model("Ambulance", ambulanceSchema);
