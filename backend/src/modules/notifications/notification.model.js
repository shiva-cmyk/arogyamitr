const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        // e.g. APPOINTMENT_REQUESTED, EMERGENCY_INCOMING, REMINDER_24H
        type: {
            type: String,
            required: true,
            maxlength: 60,
        },

        title: {
            type: String,
            required: true,
            maxlength: 200,
        },

        body: {
            type: String,
            maxlength: 1000,
        },

        // Ids the client needs to open the related screen.
        data: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },

        priority: {
            type: String,
            enum: ["NORMAL", "HIGH", "CRITICAL"],
            default: "NORMAL",
        },

        readAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });

module.exports = mongoose.model("Notification", notificationSchema);
