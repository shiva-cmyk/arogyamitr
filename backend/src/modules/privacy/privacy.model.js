const mongoose = require("mongoose");

// Requests a data principal makes under the DPDP Act (access/export and
// erasure). Kept after completion as evidence that the request was honoured.
const privacyRequestSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },

        type: {
            type: String,
            enum: ["EXPORT", "ERASURE"],
            required: true,
        },

        status: {
            type: String,
            enum: ["PENDING", "PROCESSING", "COMPLETED", "CANCELLED", "FAILED"],
            default: "PENDING",
            index: true,
        },

        reason: {
            type: String,
            trim: true,
            maxlength: 500,
        },

        // ERASURE: when the cooling-off period ends and the job may run.
        scheduledFor: {
            type: Date,
            default: null,
            index: true,
        },

        cancelledAt: {
            type: Date,
            default: null,
        },

        completedAt: {
            type: Date,
            default: null,
        },

        // Counts of what was erased / anonymised / retained. No personal data.
        summary: {
            type: mongoose.Schema.Types.Mixed,
            default: undefined,
        },

        errorMessage: {
            type: String,
            maxlength: 500,
        },
    },
    {
        timestamps: true,
    }
);

// At most one pending erasure per account, even under concurrent requests.
privacyRequestSchema.index(
    { userId: 1, type: 1 },
    {
        unique: true,
        partialFilterExpression: { type: "ERASURE", status: "PENDING" },
        name: "one_pending_erasure_per_user",
    }
);

module.exports = mongoose.model("PrivacyRequest", privacyRequestSchema);
