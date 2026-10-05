const express = require("express");

const {
    create,
    getMyReports,
    getById,
    remove,
} = require("./report.controller");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

const router = express.Router();

router.post(
    "/",
    authenticate,
    authorizeRoles("PATIENT"),
    create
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