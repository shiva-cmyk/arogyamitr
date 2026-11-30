const express = require("express");

const {
    create,
    getMyReports,
    getById,
    remove,
    upload,
    downloadFile,
} = require("./report.controller");
const {
    uploadSingleMedicalFile,
} = require("../../middleware/uploadMiddleware");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

const {
    requestAnalysis,
    confirmLabResults,
    getMyTrends,
} = require("./report.analysis");
const { respondWith } = require("../../utils/respondWith");

const router = express.Router();

router.post(
    "/",
    authenticate,
    authorizeRoles("PATIENT"),
    create
);

// Per-test trends across the patient's analysed reports.
router.get(
    "/trends",
    authenticate,
    authorizeRoles("PATIENT"),
    respondWith((req) => getMyTrends(req.user.userId))
);

// Starts AI reading of an uploaded report (needs AI consent). 202: the
// result arrives later as a notification and in report.analysis.
router.post(
    "/:id/analyze",
    authenticate,
    authorizeRoles("PATIENT"),
    async (req, res, next) => {
        try {
            const { report } = await requestAnalysis(req.user.userId, req.params.id);

            res.status(202).json({
                success: true,
                message: "Analysis started. We'll notify you when it's ready.",
                data: report,
            });
        } catch (error) {
            next(error);
        }
    }
);

// Patient checks (and corrects) transcribed values: { corrections: [{ index, value }] }
router.put(
    "/:id/lab-results/confirm",
    authenticate,
    authorizeRoles("PATIENT"),
    respondWith((req) =>
        confirmLabResults(req.user.userId, req.params.id, req.body.corrections)
    )
);

router.post(
    "/upload",
    authenticate,
    authorizeRoles("PATIENT"),
    uploadSingleMedicalFile,
    upload
);

// The owner, or a doctor with REPORTS consent, can view the file.
router.get(
    "/:id/file",
    authenticate,
    authorizeRoles("PATIENT", "DOCTOR"),
    downloadFile
);

router.get(
    "/my",
    authenticate,
    authorizeRoles("PATIENT"),
    getMyReports
);

router.get(
    "/:id",
    authenticate,
    authorizeRoles("PATIENT"),
    getById
);

router.delete(
    "/:id",
    authenticate,
    authorizeRoles("PATIENT"),
    remove
);

module.exports = router;