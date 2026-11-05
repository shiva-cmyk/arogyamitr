const express = require("express");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const { respondWith } = require("../../utils/respondWith");
const {
    getAssignment,
    updateLocation,
    updateStatus,
} = require("./driver.service");

// Mounted at /api/driver: the ambulance crew's app.
const router = express.Router();

router.use(authenticate, authorizeRoles("DRIVER"));

// Current ambulance and its active emergency (null when idle).
router.get(
    "/assignment",
    respondWith((req) => getAssignment(req.user.userId))
);

// { coordinates: [lng, lat] }, only while the ambulance is ON_TRIP.
router.put(
    "/location",
    respondWith((req) =>
        updateLocation(req.user.userId, req.body?.coordinates)
    )
);

// { status: ARRIVING | PATIENT_PICKED_UP | HOSPITAL_ARRIVED | COMPLETED }
router.put(
    "/status",
    respondWith((req) => updateStatus(req.user.userId, req.body?.status))
);

module.exports = router;
