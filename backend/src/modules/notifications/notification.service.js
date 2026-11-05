const mongoose = require("mongoose");

const Notification = require("./notification.model");
const Patient = require("../patients/patient.model");
const { emitToRoom } = require("../../config/socket");
const {
    DEFAULT_LANGUAGE,
    isMessage,
    languageFor,
    normalizeLanguage,
    render,
    t,
} = require("../../i18n");

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

// Saves a notification and pushes it live to the user's open sessions.
// Notifications are a side effect: a failure here is logged and never
// breaks the action (booking, SOS, ...) that triggered it.
//
// `title` and `body` are either final strings (e.g. a doctor's note) or
// i18n messages (msg() from src/i18n). Messages are rendered here, in the
// preferred language of whoever actually receives the notification (for a
// dependant, their guardian). `options.language` lets a caller that has
// already batch-loaded its recipients' languages skip the lookup.
const notify = async (
    userId,
    { type, title, body, data = {}, priority },
    { language } = {}
) => {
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
            language = undefined; // the guardian's language, not the caller's
        }

        const needsLanguage = Boolean(dependant) || isMessage(title) || isMessage(body);
        let lang = DEFAULT_LANGUAGE;

        if (needsLanguage) {
            lang = language ? normalizeLanguage(language) : await languageFor(userId);
        }

        // Translations run longer than English; never let a long title
        // fail validation and lose the notification.
        title = String(render(lang, title) ?? "").slice(0, 200);
        body = typeof body === "undefined" || body === null ? body : String(render(lang, body)).slice(0, 1000);

        if (dependant) {
            title = `${dependant.userId?.name || t(lang, "common.familyMember")}: ${title}`.slice(0, 200);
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
