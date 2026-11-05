const express = require("express");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const { respondWith } = require("../../utils/respondWith");
const { listMessages, sendMessage } = require("./message.service");

// Mounted at /api/appointments: /:id/messages.
const router = express.Router();

router.get(
    "/:id/messages",
    authenticate,
    authorizeRoles("PATIENT", "DOCTOR"),
    respondWith((req) => listMessages(req.user, req.params.id, req.query))
);

router.post(
    "/:id/messages",
    authenticate,
    authorizeRoles("PATIENT", "DOCTOR"),
    async (req, res, next) => {
        try {
            const message = await sendMessage(req.user, req.params.id, req.body);
            res.status(201).json({ success: true, data: message });
        } catch (error) {
            next(error);
        }
    }
);

module.exports = router;
