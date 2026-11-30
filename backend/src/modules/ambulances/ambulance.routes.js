const express = require("express");
const {
    create,
    getMine,
    getOne,
    assign,
    dispatch,
    updateLocation,
    updateStatus,
    createDriver,
    removeDriver,
} = require("./ambulance.controller");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

const router = express.Router();

// A hospital creates (or removes) the driver login for one of its own
// ambulances. Drivers can't self-register.
router.post(
    "/:id/driver",
    authenticate,
    authorizeRoles("HOSPITAL"),
    createDriver
);

router.delete(
    "/:id/driver",
    authenticate,
    authorizeRoles("HOSPITAL"),
    removeDriver
);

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

router.put(
    "/:id/assign",
    authenticate,
    authorizeRoles("HOSPITAL"),
    assign
);


router.put(
    "/:id/dispatch",
    authenticate,
    authorizeRoles("HOSPITAL"),
    dispatch
);

router.put(
    "/:id/status",
    authenticate,
    authorizeRoles("HOSPITAL"),
    updateStatus
);

router.put(
    "/:id/location",
    authenticate,
    authorizeRoles("HOSPITAL"),
    updateLocation
);



router.get(
    "/:id",
    authenticate,
    authorizeRoles("HOSPITAL"),
    getOne
);

module.exports = router;