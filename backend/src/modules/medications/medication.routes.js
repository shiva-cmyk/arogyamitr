const express = require("express");

const {
    getMyMedications,
    createManualSchedule,
    updateSchedule,
    deleteSchedule,
    logDose,
    getMyAdherence,
    getAdherenceForDoctor,
} = require("./medication.service");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const { respondWith } = require("../../utils/respondWith");

// Mounted at /api/medications: the patient's own medicines (also usable by
// a guardian acting for a dependant, see middleware/actingFor.js).
const medicationsRouter = express.Router();

medicationsRouter.use(authenticate, authorizeRoles("PATIENT"));

medicationsRouter.get("/", respondWith((req) => getMyMedications(req.user.userId)));

medicationsRouter.get(
    "/adherence",
    respondWith((req) => getMyAdherence(req.user.userId, req.query))
);

// { scheduleId, scheduledFor, status: TAKEN | SKIPPED, note? }
medicationsRouter.post("/doses", respondWith((req) => logDose(req.user, req.body)));

medicationsRouter.post("/", async (req, res, next) => {
    try {
        const schedule = await createManualSchedule(req.user.userId, req.body);

        res.status(201).json({ success: true, message: "Medicine added", data: schedule });
    } catch (error) {
        next(error);
    }
});

medicationsRouter.put(
    "/:id",
    respondWith((req) => updateSchedule(req.user.userId, req.params.id, req.body))
);

medicationsRouter.delete(
    "/:id",
    respondWith((req) => deleteSchedule(req.user.userId, req.params.id))
);

// Mounted at /api/doctors (before the public directory).
const doctorAdherenceRouter = express.Router();

doctorAdherenceRouter.get(
    "/patients/:patientId/adherence",
    authenticate,
    authorizeRoles("DOCTOR"),
    respondWith((req) =>
        getAdherenceForDoctor(req.user.userId, req.params.patientId, req.query, req.ip)
    )
);

module.exports = {
    medicationsRouter,
    doctorAdherenceRouter,
};
