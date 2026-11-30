const express = require("express");

const {
    createProfile,
    getProfile,
    updateProfile,
} = require("./hospital.controller");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const { respondWith } = require("../../utils/respondWith");
const { updateEmergencyCapacity } = require("./hospital.service");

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

// Live ER / ICU beds and the "accepting emergencies" switch.
router.put(
    "/capacity",
    authenticate,
    authorizeRoles("HOSPITAL"),
    respondWith((req) => updateEmergencyCapacity(req.user.userId, req.body))
);

module.exports = router;