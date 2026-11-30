const mongoose = require("mongoose");

const { encryptFields } = require("../../security/fieldEncryption");

// A secure text message between an appointment's patient and doctor.
// Messages are part of the medical record: there is no edit or delete.
const messageSchema = new mongoose.Schema(
    {
        appointmentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Appointment",
            required: true,
        },

        senderUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        senderRole: {
            type: String,
            enum: ["PATIENT", "DOCTOR"],
            required: true,
        },

        recipientUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        body: {
            type: String,
            required: true,
            trim: true,
            maxlength: 2000,
        },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

messageSchema.index({ appointmentId: 1, createdAt: 1 });
// Rate limiting counts a sender's recent messages per appointment.
messageSchema.index({ appointmentId: 1, senderUserId: 1, createdAt: -1 });

// Free-text clinical content, encrypted at rest (see docs/SECURITY.md).
encryptFields(messageSchema, "message", ["body"]);

module.exports = mongoose.model("Message", messageSchema);
