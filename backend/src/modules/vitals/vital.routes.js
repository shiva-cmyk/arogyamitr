const express = require("express");

const {
    ingestBatch,
    getMyVitals,
    getMySummary,
    getMyAlerts,
    getMyRules,
    getPatientVitalsForDoctor,
    getPatientSummaryForDoctor,
    getPatientRulesForDoctor,
    setPatientRules,
    getDoctorAlertWorklist,
    acknowledgeAlert,
} = require("./vital.service");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const { respondWith } = require("../../utils/respondWith");

// Mounted at /api/vitals: the patient's own readings.
const vitalsRouter = express.Router();

vitalsRouter.use(authenticate, authorizeRoles("PATIENT"));

// { readings: [{ type, value | systolic+diastolic, measuredAt, source: { kind, app?, device? }, externalId? }] }
vitalsRouter.post(
    "/batch",
    respondWith((req) => ingestBatch(req.user.userId, req.body.readings))
);

// ?type=&days=
vitalsRouter.get("/", respondWith((req) => getMyVitals(req.user.userId, req.query)));
vitalsRouter.get("/summary", respondWith((req) => getMySummary(req.user.userId, req.query)));
vitalsRouter.get("/alerts", respondWith((req) => getMyAlerts(req.user.userId, req.query)));
vitalsRouter.get("/rules", respondWith((req) => getMyRules(req.user.userId)));

// Mounted at /api/doctors (before the public directory): remote monitoring.
const doctorVitalsRouter = express.Router();
const asDoctor = [authenticate, authorizeRoles("DOCTOR")];

doctorVitalsRouter.get(
    "/vital-alerts",
    asDoctor,
    respondWith((req) => getDoctorAlertWorklist(req.user.userId, req.query))
);

doctorVitalsRouter.put(
    "/vital-alerts/:id/acknowledge",
    asDoctor,
    respondWith((req) => acknowledgeAlert(req.user.userId, req.params.id, req.body.note))
);

doctorVitalsRouter.get(
    "/patients/:patientId/vitals",
    asDoctor,
    respondWith((req) =>
        getPatientVitalsForDoctor(req.user.userId, req.params.patientId, req.query, req.ip)
    )
);

doctorVitalsRouter.get(
    "/patients/:patientId/vitals/summary",
    asDoctor,
    respondWith((req) =>
        getPatientSummaryForDoctor(req.user.userId, req.params.patientId, req.query, req.ip)
    )
);

doctorVitalsRouter.get(
    "/patients/:patientId/vital-rules",
    asDoctor,
    respondWith((req) => getPatientRulesForDoctor(req.user.userId, req.params.patientId, req.ip))
);

doctorVitalsRouter.put(
    "/patients/:patientId/vital-rules",
    asDoctor,
    respondWith((req) =>
        setPatientRules(req.user.userId, req.params.patientId, req.body.rules, req.ip)
    )
);

module.exports = {
    vitalsRouter,
    doctorVitalsRouter,
};
