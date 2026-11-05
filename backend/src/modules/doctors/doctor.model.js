const mongoose = require("mongoose");

const doctorSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true,
            index: true,
        },
        hospitalId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Hospital",
            required: true,
            index: true,
        },
        specialization: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100,
        },

        qualification: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200,
        },

        experience: {
            type: Number,
            min: 0,
            default: 0,
        },

        licenseNumber: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            maxlength: 100,
        },

        consultationFee: {
            type: Number,
            min: 0,
            default: 0,
        },

        bio: {
            type: String,
            trim: true,
            maxlength: 1000,
        },

        clinic: {
            name: {
                type: String,
                trim: true,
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
        },

        consultationTimings: [
            {
                day: {
                    type: String,
                    enum: [
                        "MONDAY",
                        "TUESDAY",
                        "WEDNESDAY",
                        "THURSDAY",
                        "FRIDAY",
                        "SATURDAY",
                        "SUNDAY",
                    ],
                },
                startTime: {
                    type: String,
                    trim: true,
                },
                endTime: {
                    type: String,
                    trim: true,
                },
            },
        ],

        // ABDM Healthcare Professionals Registry id, XX-XXXX-XXXX-XXXX.
        // Self-declared; used as the Practitioner identifier in FHIR exports.
        hprId: {
            type: String,
            trim: true,
            default: null,
        },

        // Server-owned. Set by the doctor's hospital or a platform admin,
        // and reset when the licence number or hospital changes.
        isVerified: {
            type: Boolean,
            default: false,
            index: true,
        },

        verificationStatus: {
            type: String,
            enum: ["PENDING", "VERIFIED", "REJECTED"],
            default: "PENDING",
        },

        verifiedAt: {
            type: Date,
            default: null,
        },

        verifiedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },

        verificationNote: {
            type: String,
            trim: true,
            maxlength: 500,
        },

        // Length of one bookable appointment slot.
        slotDurationMinutes: {
            type: Number,
            min: 5,
            max: 240,
            default: 15,
        },

        // The doctor also consults over video (Telemedicine Practice
        // Guidelines 2020). Patients choose the mode when booking.
        offersVideo: {
            type: Boolean,
            default: false,
        },

        // IANA time zone that consultationTimings are written in.
        timeZone: {
            type: String,
            default: "Asia/Kolkata",
        },
    },
    {
        timestamps: true,
    }
);

const Doctor = mongoose.model("Doctor", doctorSchema);

module.exports = Doctor;