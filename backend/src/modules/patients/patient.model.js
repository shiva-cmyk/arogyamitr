const mongoose = require("mongoose");

const patientSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true,
            index: true,
        },

        dateOfBirth: {
            type: Date,
        },

        gender: {
            type: String,
            enum: ["MALE", "FEMALE", "OTHER"],
        },

        bloodGroup: {
            type: String,
            enum: [
                "A+",
                "A-",
                "B+",
                "B-",
                "AB+",
                "AB-",
                "O+",
                "O-",
            ],
        },

        height: {
            type: Number,
            min: 0,
        },

        weight: {
            type: Number,
            min: 0,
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

        emergencyContact: {
            name: {
                type: String,
                trim: true,
            },
            relationship: {
                type: String,
                trim: true,
            },
            phone: {
                type: String,
                trim: true,
            },
        },

        allergies: [
            {
                type: String,
                trim: true,
            },
        ],

        medicalHistory: [
            {
                condition: {
                    type: String,
                    trim: true,
                },
                diagnosedDate: {
                    type: Date,
                },
                notes: {
                    type: String,
                    trim: true,
                },
            },
        ],
    },
    {
        timestamps: true,
    }
);

const Patient = mongoose.model("Patient", patientSchema);

module.exports = Patient;