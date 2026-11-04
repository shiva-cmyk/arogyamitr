const express = require("express");

const {
    listNotifications,
    markRead,
    markAllRead,
} = require("./notification.service");

const { authenticate } = require("../../middleware/authMiddleware");
const { respondWith } = require("../discovery/discovery.routes");

const router = express.Router();

router.use(authenticate);

// ?unread=true&page=&limit=
router.get(
    "/",
    respondWith((req) => listNotifications(req.user.userId, req.query))
);

router.put("/read-all", respondWith((req) => markAllRead(req.user.userId)));

router.put(
    "/:id/read",
    respondWith((req) => markRead(req.user.userId, req.params.id))
);

module.exports = router;
