const express = require("express");

const {
    createProfile,
    getProfile,
    updateProfile,
} = require("./patient.controller");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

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

module.exports = router;