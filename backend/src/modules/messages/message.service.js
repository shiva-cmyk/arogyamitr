const mongoose = require("mongoose");

const Message = require("./message.model");
const Appointment = require("../appointments/appointment.model");
const Patient = require("../patients/patient.model");
const Doctor = require("../doctors/doctor.model");
const User = require("../auth/auth.model");
const Notification = require("../notifications/notification.model");
const { notify } = require("../notifications/notification.service");
const { msg } = require("../../i18n");
const { participantRole } = require("../consultations/consultation.access");
const { emitToRoom } = require("../../config/socket");

const MAX_LENGTH = 2000;
const OPEN_DAYS_AFTER_COMPLETION = 7;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const DEFAULT_PAGE = 50;
const MAX_PAGE = 100;

const httpError = (message, statusCode, details) => {
    const error = new Error(message);
    error.statusCode = statusCode;

    if (details) {
        error.details = details;
    }

    return error;
};

// The appointment, the caller's side of it, and who the other side is.
const resolveThread = async (user, appointmentId) => {
    if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
        throw httpError("Invalid appointmentId", 400);
    }

    const appointment = await Appointment.findById(appointmentId);

    if (!appointment) {
        throw httpError("Appointment not found", 404);
    }

    const role = await participantRole(user, appointment);

    if (!role) {
        throw httpError(
            "Only the appointment's patient and doctor can use its messages",
            403
        );
    }

    const other =
        role === "PATIENT"
            ? await Doctor.findById(appointment.doctorId).select("userId").lean()
            : await Patient.findById(appointment.patientId).select("userId").lean();

    return { appointment, role, recipientUserId: other?.userId || null };
};

// Messaging opens at booking and stays open until seven days after the
// consultation is completed. Cancelled or rejected bookings are read-only.
const messagingWindow = (appointment, now = new Date()) => {
    const { status } = appointment;

    if (["PENDING", "CONFIRMED"].includes(status)) {
        return { canSend: true, closesAt: null, reason: null };
    }

    if (status === "COMPLETED") {
        const completedAt = appointment.completedAt || appointment.updatedAt;
        const closesAt = new Date(
            new Date(completedAt).getTime() + OPEN_DAYS_AFTER_COMPLETION * 86400000
        );
        const canSend = now <= closesAt;

        return {
            canSend,
            closesAt,
            reason: canSend
                ? null
                : `Messaging closed ${OPEN_DAYS_AFTER_COMPLETION} days after the consultation. Book a follow-up to talk to the doctor again.`,
        };
    }

    return {
        canSend: false,
        closesAt: null,
        reason: `This appointment was ${status.toLowerCase()}, so messaging is closed.`,
    };
};

// GET /api/appointments/:id/messages?before=<ISO date>&limit=
// Oldest first, so the newest page reads top to bottom.
const listMessages = async (user, appointmentId, { before, limit } = {}) => {
    const { appointment, role } = await resolveThread(user, appointmentId);
    const pageSize = Math.min(MAX_PAGE, Math.max(1, Number.parseInt(limit, 10) || DEFAULT_PAGE));
    const filter = { appointmentId: appointment._id };

    if (before) {
        const date = new Date(before);

        if (Number.isNaN(date.getTime())) {
            throw httpError("before must be a date", 400);
        }

        filter.createdAt = { $lt: date };
    }

    const newestFirst = await Message.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(pageSize + 1)
        .lean();

    const hasMore = newestFirst.length > pageSize;
    const items = newestFirst.slice(0, pageSize).reverse();

    return {
        items,
        hasMore,
        role,
        ...messagingWindow(appointment),
    };
};

const validateBody = (body) => {
    if (typeof body !== "string" || body.trim().length === 0) {
        throw httpError("Validation failed", 400, { body: "Write a message" });
    }

    if (body.trim().length > MAX_LENGTH) {
        throw httpError("Validation failed", 400, {
            body: `Messages can be at most ${MAX_LENGTH} characters`,
        });
    }

    return body.trim();
};

// One unread "new message" notification per thread is enough; more would
// just bury the inbox.
const notifyRecipient = async (message, appointment, role) => {
    try {
        const alreadyUnread = await Notification.exists({
            userId: message.recipientUserId,
            type: "MESSAGE_RECEIVED",
            "data.appointmentId": appointment._id,
            readAt: null,
        });

        if (alreadyUnread) {
            return;
        }

        const sender = await User.findById(message.senderUserId).select("name").lean();

        await notify(message.recipientUserId, {
            type: "MESSAGE_RECEIVED",
            title: msg("message.received.title", {
                sender:
                    sender?.name ||
                    msg(role === "DOCTOR" ? "message.received.yourDoctor" : "message.received.yourPatient"),
            }),
            body: msg("message.received.body"),
            data: { appointmentId: appointment._id, messageId: message._id },
        });
    } catch (error) {
        console.error("Message notification failed:", error.message);
    }
};

// POST /api/appointments/:id/messages { body }
const sendMessage = async (user, appointmentId, input = {}) => {
    const body = validateBody(input.body);
    const { appointment, role, recipientUserId } = await resolveThread(user, appointmentId);
    const window = messagingWindow(appointment);

    if (!window.canSend) {
        throw httpError(window.reason, 403);
    }

    if (!recipientUserId) {
        throw httpError("The other participant's account no longer exists", 409);
    }

    const since = new Date(Date.now() - RATE_WINDOW_MS);
    const recent = await Message.countDocuments({
        appointmentId: appointment._id,
        senderUserId: user.userId,
        createdAt: { $gte: since },
    });

    if (recent >= RATE_LIMIT) {
        throw httpError(
            `You can send up to ${RATE_LIMIT} messages an hour in one conversation. Please wait a little.`,
            429
        );
    }

    const message = await Message.create({
        appointmentId: appointment._id,
        senderUserId: user.userId,
        senderRole: role,
        recipientUserId,
        body,
    });

    const payload = message.toJSON();

    // Live to both sides (the sender may have the thread open elsewhere).
    emitToRoom(`user:${recipientUserId}`, "message:new", payload);
    emitToRoom(`user:${user.userId}`, "message:new", payload);

    await notifyRecipient(message, appointment, role);

    return message;
};

module.exports = {
    MAX_LENGTH,
    RATE_LIMIT,
    OPEN_DAYS_AFTER_COMPLETION,
    messagingWindow,
    listMessages,
    sendMessage,
};
