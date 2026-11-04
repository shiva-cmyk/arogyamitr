const express = require("express");

const {
    createProfile,
    getProfile,
    updateProfile,
} = require("./patient.controller");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

const { setAiConsent } = require("../reports/report.analysis");
const { respondWith } = require("../../utils/respondWith");

const router = express.Router();

// Create patient profile
router.post(
    "/profile",
    authenticate,
    authorizeRoles("PATIENT"),
    createProfile
);

// Get current patient's profile
router.get(
    "/profile",
    authenticate,
    authorizeRoles("PATIENT"),
    getProfile
);

// Update current patient's profile
router.put(
    "/profile",
    authenticate,
    authorizeRoles("PATIENT"),
    updateProfile
);

// AI processing consent: { text: boolean, images: boolean }
router.put(
    "/ai-consent",
    authenticate,
    authorizeRoles("PATIENT"),
    respondWith((req) => setAiConsent(req.user.userId, req.body))
);

module.exports = router;