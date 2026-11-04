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

const router = express.Router();

router.post(
    "/",
    authenticate,
    authorizeRoles("PATIENT"),
    create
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