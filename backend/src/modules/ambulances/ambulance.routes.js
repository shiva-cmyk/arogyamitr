const express = require("express");

const {
    create,
    getMine,
    getOne,
} = require("./ambulance.controller");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

const router = express.Router();

router.post(
    "/",
    authenticate,
    authorizeRoles("HOSPITAL"),
    create
);

router.get(
    "/my",
    authenticate,
    authorizeRoles("HOSPITAL"),
    getMine
);

router.get(
    "/:id",
    authenticate,
    authorizeRoles("HOSPITAL"),
    getOne
);

module.exports = router;