const Device = require("./device.model");

const PLATFORMS = ["ios", "android"];

// Expo push tokens look like ExponentPushToken[xxxx] (or ExpoPushToken[xxxx]).
const TOKEN_PATTERN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,160}\]$/;

const isExpoPushToken = (token) =>
    typeof token === "string" && TOKEN_PATTERN.test(token);

const httpError = (message, statusCode, details) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    if (details) error.details = details;
    return error;
};

// Idempotent: registering the same token again just refreshes it, and a
// token registered by another account moves to this user (same phone, new
// sign-in), so nobody keeps receiving the previous user's alerts.
const registerDevice = async (userId, { platform, expoPushToken } = {}) => {
    const errors = {};

    if (!PLATFORMS.includes(platform)) {
        errors.platform = `platform must be one of ${PLATFORMS.join(", ")}`;
    }

    if (!isExpoPushToken(expoPushToken)) {
        errors.expoPushToken = "expoPushToken must be an Expo push token";
    }

    if (Object.keys(errors).length) {
        throw httpError("Validation failed", 400, errors);
    }

    return Device.findOneAndUpdate(
        { expoPushToken },
        { $set: { userId, platform, lastSeenAt: new Date() } },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );
};

// Only the owner can remove a token (sign-out). Removing an unknown token
// is not an error, so sign-out stays idempotent.
const removeDevice = async (userId, expoPushToken) => {
    const result = await Device.deleteOne({ userId, expoPushToken });
    return { removed: result.deletedCount };
};

module.exports = {
    isExpoPushToken,
    registerDevice,
    removeDevice,
};
