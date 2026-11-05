const express = require("express");

const { registerDevice, removeDevice } = require("./device.service");
const { authenticate } = require("../../middleware/authMiddleware");
const { respondWith } = require("../../utils/respondWith");

// Mounted at /api/devices: push-notification registrations for the mobile app.
const router = express.Router();

router.use(authenticate);

// { platform: "ios" | "android", expoPushToken }
router.post("/", respondWith((req) => registerDevice(req.user.userId, req.body)));

// The client URL-encodes the token (it contains brackets).
router.delete(
    "/:token",
    respondWith((req) => removeDevice(req.user.userId, req.params.token))
);

module.exports = router;
