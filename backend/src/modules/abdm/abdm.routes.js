const express = require("express");
const rateLimit = require("express-rate-limit");

const {
    getStatus,
    saveManualAbha,
    unlinkAbha,
    startOtpLink,
    verifyOtpLink,
    confirmOtpLink,
} = require("./abdm.service");
const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const { respondWith } = require("../../utils/respondWith");

// Mounted at /api/abdm. Patient-only.
const router = express.Router();

router.use(authenticate, authorizeRoles("PATIENT"));

// OTPs cost money and reach a real phone: at most 5 OTP requests per
// patient per 15 minutes. Off in automated tests.
const otpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.ABDM_OTP_RATE_LIMIT) || 5,
    keyGenerator: (req) => `abdm-otp:${req.user.userId}`,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    message: { success: false, message: "Too many OTP requests. Please try again in 15 minutes." },
});

// { configured, environment, abha }
router.get("/status", respondWith((req) => getStatus(req.user.userId)));

// Manual, unverified entry: { number?, address? }
router.put("/abha/manual", respondWith((req) => saveManualAbha(req.user.userId, req.body)));

router.delete("/abha", respondWith((req) => unlinkAbha(req.user.userId)));

// Step 1: { loginHint: "abha-number"|"abha-address", otpSystem: "aadhaar"|"abdm", value }
router.post("/abha/otp", otpLimiter, respondWith((req) => startOtpLink(req.user.userId, req.body)));

// Step 2: { sessionId, otp } -> ABHA profile and how it matches ours
router.post("/abha/verify", respondWith((req) => verifyOtpLink(req.user.userId, req.body)));

// Step 3: { sessionId, confirm: true, acceptNameMismatch? }
router.post("/abha/confirm", respondWith((req) => confirmOtpLink(req.user.userId, req.body)));

module.exports = router;
