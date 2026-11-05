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

        // Hospitals that let the offer expire without answering. Recorded
        // separately from rejections: a timeout is not a decision.
        timedOutHospitalIds: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Hospital",
            },
        ],

        // When the current offer was made and when it escalates to the next
        // hospital if unanswered (see jobs/emergencyEscalation.js).
        offeredAt: {
            type: Date,
            default: null,
        },

        offerExpiresAt: {
            type: Date,
            default: null,
        },

        // Search radius step (km) the current hospital was found in.
        searchRadiusKm: {
            type: Number,
            default: null,
        },

        // Last time routing ran for this SOS (throttles re-scans while no
        // hospital is available).
        lastRoutedAt: {
            type: Date,
            default: null,
        },

        // History of every offer that has been answered or has lapsed. The
        // offer still waiting lives in hospitalId / offeredAt.
        offers: [
            {
                _id: false,
                hospitalId: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "Hospital",
                },
                offeredAt: Date,
                resolvedAt: Date,
                outcome: {
                    type: String,
                    enum: ["ACCEPTED", "REJECTED", "TIMED_OUT", "WITHDRAWN"],
                },
            },
        ],

        // Set once, when the emergency contact is told no hospital is free.
        noHospitalSmsSentAt: {
            type: Date,
            default: null,
        },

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

// The escalation sweep looks for open SOS requests by routing state.
emergencySchema.index({ status: 1, routingStatus: 1, offerExpiresAt: 1 });

module.exports = mongoose.model("Emergency", emergencySchema);