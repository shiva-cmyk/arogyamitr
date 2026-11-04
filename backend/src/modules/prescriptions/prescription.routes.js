const express = require("express");

const {
    create,
    getMyPrescriptions,
    getById,
    updateStatus,
} = require("./prescription.controller");

const {
    authenticate,
} = require("../../middleware/authMiddleware");

const {
    authorizeRoles,
} = require("../../middleware/roleMiddleware");

const router = express.Router();

// Doctor creates prescription
router.post(
    "/",
    authenticate,
    authorizeRoles("DOCTOR"),
    create
);

// Patient views all prescriptions
router.get(
    "/my",
    authenticate,
    authorizeRoles("PATIENT"),
    getMyPrescriptions
);

// Patient views one prescription
router.get(
    "/:id",
    authenticate,
    authorizeRoles("PATIENT"),
    getById
);

// Doctor updates prescription status
router.put(
    "/:id/status",
    authenticate,
    authorizeRoles("DOCTOR"),
    updateStatus
);

module.exports = router;