const mongoose = require("mongoose");

const hospitalSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true,
            index: true,
        },

        hospitalName: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200,
        },

        registrationNumber: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            maxlength: 100,
        },

        hospitalType: {
            type: String,
            enum: [
                "GOVERNMENT",
                "PRIVATE",
                "MULTISPECIALTY",
                "SPECIALTY",
                "CLINIC",
            ],
            default: "PRIVATE",
        },

        description: {
            type: String,
            trim: true,
            maxlength: 1000,
        },

        phone: {
            type: String,
            trim: true,
        },

        email: {
            type: String,
            trim: true,
            lowercase: true,
        },

        website: {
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
        location: {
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

        specializations: [
            {
                type: String,
                trim: true,
            },
        ],

        facilities: [
            {
                type: String,
                trim: true,
            },
        ],

        emergencyAvailable: {
            type: Boolean,
            default: false,
        },

        operatingHours: [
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
                openTime: {
                    type: String,
                    trim: true,
                },
                closeTime: {
                    type: String,
                    trim: true,
                },
            },
        ],

        isVerified: {
            type: Boolean,
            default: false,
        },
    },
    {
        timestamps: true,
    }
);
hospitalSchema.index({ location: "2dsphere" });
const Hospital = mongoose.model("Hospital", hospitalSchema);

module.exports = Hospital;