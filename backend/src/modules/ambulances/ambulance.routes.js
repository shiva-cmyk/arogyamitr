const express = require("express");
const {
    create,
    getMine,
    getOne,
    assign,
    dispatch,
    updateLocation,
    updateStatus,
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