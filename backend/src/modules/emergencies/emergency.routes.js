const express = require("express");
const {
    create,
    getMine,
    getOne,
    cancel,
    getNearbyHospitals,
    selectHospital,
    sendToNearbyHospital,
    respond,
    getHospitalInbox,
} = require("./emergency.controller");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const router = express.Router();

// Patient creates an SOS emergency request
router.post(
    "/",
    authenticate,
    authorizeRoles("PATIENT"),
    create
);

// Patient views all their emergency requests
router.get(
    "/my",
    authenticate,
    authorizeRoles("PATIENT"),
    getMine
);

// Hospital views SOS requests offered to it and the ones it is handling.
// Declared before "/:id" so "hospital" is not treated as an emergency id.
router.get(
    "/hospital/inbox",
    authenticate,
    authorizeRoles("HOSPITAL"),
    getHospitalInbox
);

router.get(
    "/:id/nearby-hospitals",
    authenticate,
    authorizeRoles("PATIENT"),
    getNearbyHospitals
);

// Patient selects a hospital for the emergency
router.put(
    "/:id/select-hospital",
    authenticate,
    authorizeRoles("PATIENT"),
    selectHospital
);
router.post(
    "/:id/send-nearby",
    authenticate,
    authorizeRoles("PATIENT"),
    sendToNearbyHospital
);

router.put(
    "/:id/respond",
    authenticate,
    authorizeRoles("HOSPITAL"),
    respond
);
// Patient views one emergency request
router.get(
    "/:id",
    authenticate,
    authorizeRoles("PATIENT"),
    getOne
);

// Patient cancels an emergency request
router.put(
    "/:id/cancel",
    authenticate,
    authorizeRoles("PATIENT"),
    cancel
);

module.exports = router;