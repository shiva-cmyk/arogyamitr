const express = require("express");

const {
    exportUserData,
    listRequests,
    requestErasure,
    cancelRequest,
} = require("./privacy.service");
const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const { respondWith } = require("../../utils/respondWith");

// Mounted at /api/privacy: the data principal's rights under the DPDP Act.
const router = express.Router();

router.use(authenticate);

// Everything we hold about the signed-in person, as a JSON download.
router.get("/export", async (req, res, next) => {
    try {
        const data = await exportUserData(req.user.userId);
        const date = new Date().toISOString().slice(0, 10);

        res.setHeader(
            "Content-Disposition",
            `attachment; filename="arogya-mitra-data-${date}.json"`
        );
        res.status(200).json({
            success: true,
            message: "Your data export",
            data,
        });
    } catch (error) {
        next(error);
    }
});

router.get("/requests", respondWith((req) => listRequests(req.user.userId)));

// Doctors and hospitals hold records about patients, so their accounts are
// closed through support, not self-service.
router.post("/erasure-request", authorizeRoles("PATIENT"), async (req, res, next) => {
    try {
        const request = await requestErasure(req.user.userId, req.body || {});

        res.status(201).json({
            success: true,
            message: "Your account is scheduled for deletion. You can cancel during the waiting period.",
            data: request,
        });
    } catch (error) {
        next(error);
    }
});

router.put(
    "/requests/:id/cancel",
    respondWith((req) => cancelRequest(req.user.userId, req.params.id))
);

module.exports = router;
