const mongoose = require("mongoose");

// A phone that can receive push notifications for a signed-in user.
// One document per Expo push token: if the same phone signs in as someone
// else, the token moves to the new user.
const deviceSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },

        platform: {
            type: String,
            enum: ["ios", "android"],
            required: true,
        },

        expoPushToken: {
            type: String,
            required: true,
            unique: true,
            maxlength: 200,
        },

        lastSeenAt: {
            type: Date,
            default: Date.now,
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model("Device", deviceSchema);
