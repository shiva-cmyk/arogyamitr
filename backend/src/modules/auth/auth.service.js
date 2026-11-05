const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");

const User = require("./auth.model");
const { LoginThrottle, PasswordReset } = require("./accountSecurity.model");
const {
    createSession,
    publicUser,
    revokeAllSessions,
    sha256,
} = require("./session.service");
const { PRIVACY_NOTICE_VERSION } = require("../../config/privacy");
const { sendEmail, appUrl } = require("../../services/email");
const { logger } = require("../../utils/logger");

const BCRYPT_ROUNDS = 12;
const MAX_FAILED_LOGINS = () => Number(process.env.LOGIN_MAX_FAILURES) || 5;
const LOCKOUT_MINUTES = () => Number(process.env.LOGIN_LOCKOUT_MINUTES) || 15;
const RESET_TTL_MINUTES = () => Number(process.env.PASSWORD_RESET_TTL_MINUTES) || 30;

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const invalidCredentials = () => httpError("Invalid email or password", 401);

const normalizeEmail = (email) => email.trim().toLowerCase();

// Compared against when the email is unknown, so both paths cost one bcrypt.
let dummyHash;
const getDummyHash = () => {
    dummyHash = dummyHash || bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), BCRYPT_ROUNDS);
    return dummyHash;
};

// ---------- Registration ----------

const registerUser = async ({
    name,
    email,
    password,
    role,
    phone,
    acceptPrivacyNotice,
    preferredLanguage,
}) => {
    const normalizedEmail = normalizeEmail(email);

    const existingUser = await User.findOne({
        email: normalizedEmail,
    });

    if (existingUser) {
        const error = new Error("User with this email already exists");
        error.statusCode = 409;
        throw error;
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const user = await User.create({
        name: name.trim(),
        email: normalizedEmail,
        password: hashedPassword,
        role: role || "PATIENT",
        phone: phone?.trim(),
        ...(preferredLanguage && { preferredLanguage }),
        ...(acceptPrivacyNotice === true && {
            consentToTermsAt: new Date(),
            privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
        }),
    });

    return {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        isActive: user.isActive,
        preferredLanguage: user.preferredLanguage,
        createdAt: user.createdAt,
        consentToTermsAt: user.consentToTermsAt,
        privacyNoticeVersion: user.privacyNoticeVersion,
    };
};

// ---------- Per-account lockout ----------

const throttleKey = (normalizedEmail) => sha256(`login:${normalizedEmail}`);

const assertNotLocked = async (key) => {
    const throttle = await LoginThrottle.findOne({ key }).lean();

    if (throttle?.lockedUntil && throttle.lockedUntil > new Date()) {
        const minutes = Math.ceil((throttle.lockedUntil - Date.now()) / 60000);
        throw httpError(
            `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}, or reset your password.`,
            429
        );
    }
};

const recordFailure = async (key) => {
    const now = Date.now();
    const update = {
        $inc: { failures: 1 },
        $set: { expiresAt: new Date(now + 24 * 3600 * 1000) },
    };

    let throttle;

    try {
        throttle = await LoginThrottle.findOneAndUpdate({ key }, update, {
            upsert: true,
            returnDocument: "after",
        });
    } catch (error) {
        if (error.code !== 11000) throw error;
        // Two failures raced to create the record; the second one updates.
        throttle = await LoginThrottle.findOneAndUpdate({ key }, update, {
            returnDocument: "after",
        });
    }

    if (throttle.failures >= MAX_FAILED_LOGINS()) {
        await LoginThrottle.updateOne(
            { key },
            {
                $set: {
                    failures: 0,
                    lockedUntil: new Date(now + LOCKOUT_MINUTES() * 60000),
                },
            }
        );

        logger.warn("account sign-in locked after repeated failures", {
            event: "auth.lockout",
        });
    }
};

const clearFailures = (key) => LoginThrottle.deleteOne({ key });

// ---------- Login ----------

// meta: { client, userAgent, ip }
const loginUser = async ({ email, password }, meta = {}) => {
    const normalizedEmail = normalizeEmail(email);
    const key = throttleKey(normalizedEmail);

    await assertNotLocked(key);

    const user = await User.findOne({
        email: normalizedEmail,
    });

    // Same work and same answer whether or not the account exists.
    const isPasswordValid = await bcrypt.compare(
        password,
        user ? user.password : getDummyHash()
    );

    if (!user || !isPasswordValid) {
        await recordFailure(key);
        throw invalidCredentials();
    }

    if (!user.isActive) {
        const error = new Error("User account is inactive");
        error.statusCode = 403;
        throw error;
    }

    await clearFailures(key);

    const issued = await createSession(user, meta);

    return { user, ...issued };
};

const getCurrentUser = async (userId) => {
    const user = await User.findById(userId).select("-password -tokenVersion");

    if (!user) {
        const error = new Error("User not found");
        error.statusCode = 404;
        throw error;
    }

    return user;
};

// ---------- Preferences ----------

// PUT /api/auth/preferences. Input is validated by the controller.
const updatePreferences = async (userId, { preferredLanguage }) => {
    const user = await User.findOneAndUpdate(
        { _id: userId, deletedAt: null },
        { $set: { preferredLanguage } },
        { returnDocument: "after", runValidators: true }
    );

    if (!user) {
        throw httpError("User not found", 404);
    }

    return publicUser(user);
};

// ---------- Password change ----------

const notifyPasswordChanged = (user) =>
    sendEmail({
        to: user.email,
        tag: "password-changed",
        subject: "Your Arogya Mitra password was changed",
        text:
            `Hello ${user.name},\n\n` +
            "The password for your Arogya Mitra account was just changed, and you were signed out on your other devices.\n\n" +
            `If this wasn't you, reset your password now at ${appUrl()}/forgot-password and contact support.\n`,
    });

const setNewPassword = async (user, newPassword) => {
    user.password = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.passwordChangedAt = new Date();
    await user.save();
};

// Changes the password, signs out every session (all devices), and opens a
// fresh session for the device that made the change.
const changePassword = async (userId, { currentPassword, newPassword }, meta = {}) => {
    const user = await User.findById(userId);

    if (!user) {
        throw httpError("User not found", 404);
    }

    const key = throttleKey(user.email);
    await assertNotLocked(key);

    if (!(await bcrypt.compare(currentPassword, user.password))) {
        await recordFailure(key);
        const error = httpError("Your current password is not correct", 400);
        error.details = { currentPassword: "Your current password is not correct" };
        throw error;
    }

    await setNewPassword(user, newPassword);
    await revokeAllSessions(user._id, "PASSWORD_CHANGED");
    notifyPasswordChanged(user);

    logger.info("password changed", { event: "auth.password_changed", userId: user._id.toString() });

    const issued = await createSession(user, meta);

    return { user, ...issued };
};

// ---------- Password reset ----------

const requestPasswordReset = async ({ email }) => {
    const user = await User.findOne({
        email: normalizeEmail(email),
        isActive: true,
        deletedAt: null,
    });

    if (!user) {
        return; // same response as a real account; nothing to send
    }

    const token = crypto.randomBytes(32).toString("base64url");
    const now = new Date();

    // Only the newest link works.
    await PasswordReset.updateMany(
        { userId: user._id, usedAt: null },
        { $set: { usedAt: now } }
    );

    await PasswordReset.create({
        userId: user._id,
        tokenHash: sha256(token),
        expiresAt: new Date(now.getTime() + RESET_TTL_MINUTES() * 60000),
    });

    // The token goes in the URL fragment, which browsers never send to
    // servers or in Referer headers.
    const link = `${appUrl()}/reset-password#token=${token}`;

    // Not awaited: response time must not reveal whether we sent anything.
    sendEmail({
        to: user.email,
        tag: "password-reset",
        subject: "Reset your Arogya Mitra password",
        text:
            `Hello ${user.name},\n\n` +
            `Someone (hopefully you) asked to reset your Arogya Mitra password. Open this link within ${RESET_TTL_MINUTES()} minutes to choose a new one:\n\n` +
            `${link}\n\n` +
            "The link works once. If you didn't ask for this, ignore this email; your password stays the same.\n",
    });
};

const confirmPasswordReset = async ({ token, password }) => {
    const now = new Date();
    const reset = await PasswordReset.findOneAndUpdate(
        { tokenHash: sha256(token), usedAt: null, expiresAt: { $gt: now } },
        { $set: { usedAt: now } },
        { returnDocument: "after" }
    );

    const user = reset && (await User.findOne({ _id: reset.userId, isActive: true, deletedAt: null }));

    if (!user) {
        throw httpError("This reset link is invalid or has expired. Please request a new one.", 400);
    }

    await setNewPassword(user, password);
    await revokeAllSessions(user._id, "PASSWORD_RESET");
    await clearFailures(throttleKey(user.email));
    notifyPasswordChanged(user);

    logger.info("password reset completed", { event: "auth.password_reset", userId: user._id.toString() });
};

module.exports = {
    registerUser,
    loginUser,
    getCurrentUser,
    updatePreferences,
    changePassword,
    requestPasswordReset,
    confirmPasswordReset,
    publicUser,
};
