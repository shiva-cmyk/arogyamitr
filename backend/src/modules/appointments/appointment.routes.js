const express = require("express");

const {
    create,
    getMyAppointments,
    getDoctorAppointmentsList,
    updateStatus,
} = require("./appointment.controller");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

const router = express.Router();

// Patient creates an appointment.
router.post(
    "/",
    authenticate,
    authorizeRoles("PATIENT"),
    create
);

// Patient views their appointments.
router.get(
    "/my",
    authenticate,
    authorizeRoles("PATIENT"),
    getMyAppointments
);

// Doctor views appointments assigned to them.
router.get(
    "/doctor",
    authenticate,
    authorizeRoles("DOCTOR"),
    getDoctorAppointmentsList
);

// Patient / Doctor / Hospital can update an appointment,
// but the service layer enforces what each role is allowed to do.
router.put(
    "/:id/status",
    authenticate,
    authorizeRoles("PATIENT", "DOCTOR", "HOSPITAL"),
    updateStatus
);

module.exports = router;