const express = require("express");
const {
    create,
    getMine,
    getOne,
    cancel,
    getNearbyHospitals,
    respond,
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

router.get(
    "/:id/nearby-hospitals",
    authenticate,
    authorizeRoles("PATIENT"),
    getNearbyHospitals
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