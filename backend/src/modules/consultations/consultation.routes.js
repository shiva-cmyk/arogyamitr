const express = require("express");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const { respondWith } = require("../../utils/respondWith");
const {
    getConsultation,
    recordPatientConsent,
    confirmPatientIdentity,
    saveDoctorNotes,
    completeConsultation,
    getIceServers,
} = require("./consultation.service");

// Every route is keyed by the appointment; the service checks that the
// caller is that appointment's patient or doctor.
const router = express.Router();

router.use(authenticate, authorizeRoles("PATIENT", "DOCTOR"));

router.get(
    "/:appointmentId",
    respondWith((req) => getConsultation(req.user, req.params.appointmentId))
);

router.get(
    "/:appointmentId/ice-servers",
    respondWith((req) => getIceServers(req.user, req.params.appointmentId))
);

router.post(
    "/:appointmentId/consent",
    authorizeRoles("PATIENT"),
    respondWith((req) => recordPatientConsent(req.user, req.params.appointmentId, req.body))
);

router.post(
    "/:appointmentId/identity",
    authorizeRoles("DOCTOR"),
    respondWith((req) => confirmPatientIdentity(req.user, req.params.appointmentId, req.body))
);

router.put(
    "/:appointmentId/notes",
    authorizeRoles("DOCTOR"),
    respondWith((req) => saveDoctorNotes(req.user, req.params.appointmentId, req.body))
);

router.post(
    "/:appointmentId/complete",
    authorizeRoles("DOCTOR"),
    respondWith((req) => completeConsultation(req.user, req.params.appointmentId, req.body))
);

module.exports = router;
