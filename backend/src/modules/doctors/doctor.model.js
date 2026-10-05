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

        isVerified: {
            type: Boolean,
            default: false,
        },
    },
    {
        timestamps: true,
    }
);

const Doctor = mongoose.model("Doctor", doctorSchema);

module.exports = Doctor;