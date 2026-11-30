const express = require("express");

const {
    grantAccess,
    listGrants,
    revokeGrant,
    getAccessLog,
    listDoctorPatients,
    getPatientRecordForDoctor,
} = require("./consent.service");
const { getPreConsultSummary } = require("./preConsultSummary");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const { respondWith } = require("../../utils/respondWith");

// Mounted at /api/consents: the patient's consent centre.
const consentRouter = express.Router();

consentRouter.use(authenticate, authorizeRoles("PATIENT"));

consentRouter.get("/", respondWith((req) => listGrants(req.user.userId)));

consentRouter.post("/", async (req, res, next) => {
    try {
        const grant = await grantAccess(req.user.userId, req.body);

        res.status(201).json({
            success: true,
            message: "Access granted",
            data: grant,
        });
    } catch (error) {
        next(error);
    }
});

consentRouter.get(
    "/access-log",
    respondWith((req) => getAccessLog(req.user.userId, req.query))
);

consentRouter.put(
    "/:id/revoke",
    respondWith((req) => revokeGrant(req.user.userId, req.params.id))
);

// Mounted at /api/doctors (before the public directory): a doctor's
// consented patients.
const doctorPatientsRouter = express.Router();

doctorPatientsRouter.get(
    "/patients",
    authenticate,
    authorizeRoles("DOCTOR"),
    respondWith((req) => listDoctorPatients(req.user.userId))
);

// One-glance briefing before a consultation (consented sections only).
doctorPatientsRouter.get(
    "/patients/:patientId/summary",
    authenticate,
    authorizeRoles("DOCTOR"),
    respondWith((req) =>
        getPreConsultSummary(req.user.userId, req.params.patientId, { ip: req.ip })
    )
);

doctorPatientsRouter.get(
    "/patients/:patientId",
    authenticate,
    authorizeRoles("DOCTOR"),
    respondWith((req) =>
        getPatientRecordForDoctor(req.user.userId, req.params.patientId, {
            ip: req.ip,
        })
    )
);

module.exports = {
    consentRouter,
    doctorPatientsRouter,
};
