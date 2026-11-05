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

        // The guardian who raised this SOS for a dependant, from the
        // guardian's own device and location. Null when the patient raised
        // it themselves.
        raisedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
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

        // While REQUESTED: the hospital the SOS is currently offered to.
        // After acceptance: the hospital handling the emergency.
        hospitalId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Hospital",
            default: null,
            index: true,
        },

        // Hospitals that declined. A rejection moves the SOS on to the next
        // nearest hospital; it never cancels the emergency.
        rejectedHospitalIds: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Hospital",
            },
        ],

        routingStatus: {
            type: String,
            enum: [
                "UNROUTED",
                "AWAITING_HOSPITAL",
                "NO_HOSPITAL_AVAILABLE",
                "ACCEPTED",
            ],
            default: "UNROUTED",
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

        ambulanceDispatchedAt: {
            type: Date,
            default: null,
        },

        arrivingAt: {
            type: Date,
            default: null,
        },

        patientPickedUpAt: {
            type: Date,
            default: null,
        },

        hospitalArrivedAt: {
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