const mongoose = require("mongoose");

const Notification = require("./notification.model");
const Patient = require("../patients/patient.model");
const { emitToRoom } = require("../../config/socket");

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

// Saves a notification and pushes it live to the user's open sessions.
// Notifications are a side effect: a failure here is logged and never
// breaks the action (booking, SOS, ...) that triggered it.
const notify = async (userId, { type, title, body, data = {}, priority }) => {
    if (!userId) {
        return null;
    }

    try {
        // A dependant cannot sign in, so their notifications go to the
        // guardian who manages their profile, labelled with their name.
        const dependant = await Patient.findOne({ userId, managedBy: { $ne: null } })
            .select("managedBy userId")
            .populate("userId", "name")
            .lean();

        if (dependant) {
            userId = dependant.managedBy;
            title = `${dependant.userId?.name || "Family member"}: ${title}`.slice(0, 200);
            data = { ...data, actingForPatientId: dependant._id };
        }

        const notification = await Notification.create({
            userId,
            type,
            title,
            body,
            data,
            priority,
        });

        emitToRoom(`user:${userId}`, "notification", notification);
        require("../../services/push").pushNotification(userId, notification); // Mobile push to registered phones (modules/devices); fire-and-forget, never throws.

        return notification;
    } catch (error) {
        console.error(`Notification ${type} failed:`, error.message);
        return null;
    }
};

const listNotifications = async (userId, { page, limit, unread } = {}) => {
    const pageSize = Math.min(100, Math.max(1, Number(limit) || 30));
    const pageNumber = Math.max(1, Number(page) || 1);
    const filter = { userId };

    if (unread === "true") {
        filter.readAt = null;
    }

    const [items, unreadCount] = await Promise.all([
        Notification.find(filter)
            .sort({ createdAt: -1 })
            .skip((pageNumber - 1) * pageSize)
            .limit(pageSize),
        Notification.countDocuments({ userId, readAt: null }),
    ]);

    return { items, unreadCount };
};

const markRead = async (userId, notificationId) => {
    if (!mongoose.Types.ObjectId.isValid(notificationId)) {
        throw httpError("Invalid notificationId", 400);
    }

    const notification = await Notification.findOneAndUpdate(
        { _id: notificationId, userId },
        { $set: { readAt: new Date() } },
        { returnDocument: "after" }
    );

    if (!notification) {
        throw httpError("Notification not found", 404);
    }

    return notification;
};

const markAllRead = async (userId) => {
    const result = await Notification.updateMany(
        { userId, readAt: null },
        { $set: { readAt: new Date() } }
    );

    return { updated: result.modifiedCount };
};

module.exports = {
    notify,
    listNotifications,
    markRead,
    markAllRead,
};
