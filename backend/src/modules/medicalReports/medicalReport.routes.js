const express = require("express");

const {
    create,
    getMyReports,
    getById,
} = require("./medicalReport.controller");

const {
    authenticate,
} = require("../../middleware/authMiddleware");

const {
    authorizeRoles,
} = require("../../middleware/roleMiddleware");

const router = express.Router();

// Patient creates medical report
router.post(
    "/",
    authenticate,
    authorizeRoles("PATIENT"),
    create
);

// Patient gets all medical reports
router.get(
    "/my",
    authenticate,
    authorizeRoles("PATIENT"),
    getMyReports
);

// Patient gets one medical report
router.get(
    "/:id",
    authenticate,
    authorizeRoles("PATIENT"),
    getById
);

module.exports = router;