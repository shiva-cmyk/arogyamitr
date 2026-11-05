const mongoose = require("mongoose");

// One attempt to link an ABHA by OTP: OTP sent -> OTP verified (ABHA
// profile fetched) -> patient confirms -> linked. Short-lived; MongoDB's
// TTL monitor deletes it after expiresAt, and the service also refuses
// expired sessions directly.
const abhaLinkSessionSchema = new mongoose.Schema(
    {
        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
            index: true,
        },

        loginHint: {
            type: String,
            enum: ["abha-number", "abha-address"],
            required: true,
        },

        otpSystem: {
            type: String,
            enum: ["aadhaar", "abdm"],
            required: true,
        },

        scope: [String],

        // What the patient typed, to check ABDM returned the same ABHA.
        requested: { type: String, select: false },

        // ABDM transaction id for the OTP.
        txnId: { type: String, select: false },

        status: {
            type: String,
            enum: ["OTP_SENT", "VERIFIED", "LINKED", "FAILED"],
            default: "OTP_SENT",
        },

        attempts: { type: Number, default: 0 },

        // Fields from the ABHA profile needed for the confirmation step.
        abhaProfile: {
            abhaNumber: String,
            abhaAddress: String,
            name: String,
            gender: String,
            dateOfBirthText: String,
        },

        match: {
            name: { type: Boolean, default: null },
            dateOfBirth: { type: Boolean, default: null },
            gender: { type: Boolean, default: null },
        },

        expiresAt: {
            type: Date,
            required: true,
            index: { expires: 0 },
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model("AbhaLinkSession", abhaLinkSessionSchema);
