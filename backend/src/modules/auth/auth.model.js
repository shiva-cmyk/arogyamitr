const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            minlength: 2,
            maxlength: 100,
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        password: {
            type: String,
            required: true,
            minlength: 8,
        },

        role: {
            type: String,
            // ADMIN accounts cannot self-register; see scripts/createAdmin.js.
            // DRIVER accounts are created by a hospital for one of its
            // ambulances (POST /ambulances/:id/driver), never self-registered.
            enum: ["PATIENT", "DOCTOR", "HOSPITAL", "ADMIN", "DRIVER"],
            default: "PATIENT",
        },

        phone: {
            type: String,
            trim: true,
        },

        isActive: {
            type: Boolean,
            default: true,
        },
    },
    {
        timestamps: true,
    }
);

const User = mongoose.model("User", userSchema);

module.exports = User;