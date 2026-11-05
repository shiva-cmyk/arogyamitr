// Expo push sender for the patient mobile app.
//
// Push is a best-effort copy of a stored notification: the Notification
// document (and the socket event) remain the source of truth. Nothing here
// ever throws, and callers do not wait for delivery.
//
// Env:
//   EXPO_PUSH_URL      override the Expo endpoint (tests point it at a fake)
//   EXPO_ACCESS_TOKEN  optional; required only if "enhanced push security"
//                      is switched on for the Expo project
//   PUSH_DISABLED=true turn push off entirely (e.g. local demos)
const Device = require("../modules/devices/device.model");

const DEFAULT_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const CHUNK_SIZE = 100; // Expo accepts at most 100 messages per request.
const TIMEOUT_MS = 10000;

// Android notification channels created by the app (see mobile/src/push).
const CHANNEL_FOR_PRIORITY = {
    CRITICAL: "critical",
    HIGH: "alerts",
    NORMAL: "default",
};

const chunk = (items, size) => {
    const chunks = [];
    for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
    return chunks;
};

// One Expo message for one device. `data` carries the ids the app needs to
// open the right screen when the notification is tapped.
const toMessage = (to, notification) => {
    const priority = notification.priority || "NORMAL";
    const urgent = priority === "CRITICAL" || priority === "HIGH";
    const data =
        notification.data && typeof notification.data === "object" ? notification.data : {};

    return {
        to,
        title: notification.title,
        body: notification.body || undefined,
        data: {
            ...JSON.parse(JSON.stringify(data)),
            notificationId: notification._id ? String(notification._id) : undefined,
            type: notification.type,
            priority,
        },
        priority: urgent ? "high" : "default",
        sound: urgent ? "default" : undefined,
        channelId: CHANNEL_FOR_PRIORITY[priority] || CHANNEL_FOR_PRIORITY.NORMAL,
        // iOS: break through Focus for critical alerts (true "critical"
        // alerts need an Apple entitlement we do not have).
        interruptionLevel: priority === "CRITICAL" ? "time-sensitive" : undefined,
    };
};

const postChunk = async (messages) => {
    const headers = {
        Accept: "application/json",
        "Content-Type": "application/json",
    };

    if (process.env.EXPO_ACCESS_TOKEN) {
        headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
    }

    const response = await fetch(process.env.EXPO_PUSH_URL || DEFAULT_PUSH_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(messages),
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!response.ok) {
        throw new Error(`Expo push responded ${response.status}`);
    }

    const payload = await response.json();
    return Array.isArray(payload?.data) ? payload.data : [];
};

// Sends prepared messages in chunks of 100. Tokens Expo reports as
// DeviceNotRegistered (app uninstalled, token rotated) are deleted.
const sendMessages = async (messages) => {
    const result = { sent: 0, failed: 0, removed: 0 };
    const invalidTokens = [];

    for (const group of chunk(messages, CHUNK_SIZE)) {
        try {
            const tickets = await postChunk(group);

            group.forEach((message, index) => {
                const ticket = tickets[index];

                if (ticket?.status === "ok") {
                    result.sent += 1;
                    return;
                }

                result.failed += 1;

                if (ticket?.details?.error === "DeviceNotRegistered") {
                    invalidTokens.push(message.to);
                }
            });
        } catch (error) {
            result.failed += group.length;
            console.error("Push send failed:", error.message);
        }
    }

    if (invalidTokens.length) {
        try {
            const removal = await Device.deleteMany({ expoPushToken: { $in: invalidTokens } });
            result.removed = removal.deletedCount;
        } catch (error) {
            console.error("Removing invalid push tokens failed:", error.message);
        }
    }

    return result;
};

// Pushes a stored notification to every registered device of the user.
// Resolves with { sent, failed, removed }; never rejects.
const pushNotification = async (userId, notification) => {
    try {
        if (!userId || !notification || process.env.PUSH_DISABLED === "true") {
            return { sent: 0, failed: 0, removed: 0 };
        }

        const devices = await Device.find({ userId }).select("expoPushToken").lean();

        if (devices.length === 0) {
            return { sent: 0, failed: 0, removed: 0 };
        }

        return await sendMessages(
            devices.map((device) => toMessage(device.expoPushToken, notification))
        );
    } catch (error) {
        console.error("Push notification failed:", error.message);
        return { sent: 0, failed: 0, removed: 0 };
    }
};

module.exports = {
    CHUNK_SIZE,
    toMessage,
    sendMessages,
    pushNotification,
};
