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

const {
    getDoctorPrescriptions,
} = require("./prescription.service");
const { respondWith } = require("../../utils/respondWith");

const router = express.Router();

// Doctor creates prescription
router.post(
    "/",
    authenticate,
    authorizeRoles("DOCTOR"),
    create
);

// Doctor views prescriptions they wrote
router.get(
    "/doctor",
    authenticate,
    authorizeRoles("DOCTOR"),
    respondWith((req) => getDoctorPrescriptions(req.user.userId))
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