const express = require("express");

const {
    createProfile,
    getProfile,
    updateProfile,
} = require("./hospital.controller");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

const router = express.Router();

router.post(
    "/profile",
    authenticate,
    authorizeRoles("HOSPITAL"),
    createProfile
);

router.get(
    "/profile",
    authenticate,
    authorizeRoles("HOSPITAL"),
    getProfile
);

router.put(
    "/profile",
    authenticate,
    authorizeRoles("HOSPITAL"),
    updateProfile
);

module.exports = router;