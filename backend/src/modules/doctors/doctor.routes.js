const express = require("express");

const {
    createProfile,
    getProfile,
    updateProfile,
} = require("./doctor.controller");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

const router = express.Router();

// Create doctor profile
router.post(
    "/profile",
    authenticate,
    authorizeRoles("DOCTOR"),
    createProfile
);

// Get current doctor's profile
router.get(
    "/profile",
    authenticate,
    authorizeRoles("DOCTOR"),
    getProfile
);

// Update current doctor's profile
router.put(
    "/profile",
    authenticate,
    authorizeRoles("DOCTOR"),
    updateProfile
);

module.exports = router;