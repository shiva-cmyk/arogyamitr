const express = require("express");

const { exportForPatient, exportForDoctor } = require("./fhir.service");
const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

// FHIR R4 export, mounted at /api/fhir. Responses are raw FHIR resources
// (not the usual { success, data } envelope) with the FHIR media type.
// Errors still use the standard JSON envelope.
const router = express.Router();

const sendFhir = (build) => async (req, res, next) => {
    try {
        const bundle = await build(req);

        res.status(200)
            .set("Cache-Control", "no-store")
            .type("application/fhir+json")
            .send(JSON.stringify(bundle));
    } catch (error) {
        next(error);
    }
};

// GET /api/fhir/patients/me/bundle?type=prescriptions|reports|consultations|wellness|all&days=30
router.get(
    "/patients/me/bundle",
    authenticate,
    authorizeRoles("PATIENT"),
    sendFhir((req) => exportForPatient(req.user.userId, req.query))
);

// GET /api/fhir/doctors/patients/:patientId/bundle?type=...
router.get(
    "/doctors/patients/:patientId/bundle",
    authenticate,
    authorizeRoles("DOCTOR"),
    sendFhir((req) =>
        exportForDoctor(req.user.userId, req.params.patientId, req.query, { ip: req.ip })
    )
);

module.exports = router;
