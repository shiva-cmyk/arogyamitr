const {
    validateRegisterInput,
    validateLoginInput,
    validatePasswordChange,
    validatePreferences,
    validateResetRequest,
    validateResetConfirm,
} = require("./auth.validation");

const {
    registerUser,
    loginUser,
    getCurrentUser,
    updatePreferences,
    changePassword,
    requestPasswordReset,
    confirmPasswordReset,
    publicUser,
} = require("./auth.service");
const {
    rotateRefreshToken,
    revokeByRefreshToken,
    revokeSession,
    revokeAllSessions,
    listSessions,
} = require("./session.service");
const {
    clientType,
    readRefreshToken,
    clearRefreshCookie,
    assertTrustedOrigin,
    sessionPayload,
} = require("./auth.transport");
const { requireNoticeAcceptance } = require("../../config/privacy");

const validationFailed = (res, errors) =>
    res.status(400).json({
        success: false,
        message: "Validation failed",
        errors,
    });

const deviceMeta = (req) => ({
    client: clientType(req),
    userAgent: req.get("user-agent"),
    ip: req.ip,
});

const register = async (req, res, next) => {
    try {
        const validation = validateRegisterInput(req.body, {
            requireNotice: requireNoticeAcceptance(),
        });

        if (!validation.isValid) {
            return validationFailed(res, validation.errors);
        }

        const user = await registerUser(req.body);

        return res.status(201).json({
            success: true,
            message: "User registered successfully",
            data: user,
        });
    } catch (error) {
        next(error);
    }
};

const login = async (req, res, next) => {
    try {
        const validation = validateLoginInput(req.body);

        if (!validation.isValid) {
            return validationFailed(res, validation.errors);
        }

        const issued = await loginUser(req.body, deviceMeta(req));

        return res.status(200).json({
            success: true,
            message: "Login successful",
            data: sessionPayload(req, res, issued, publicUser),
        });
    } catch (error) {
        next(error);
    }
};

// Exchanges the refresh token (cookie, or body for mobile) for a new access
// token, rotating the refresh token.
const refresh = async (req, res, next) => {
    try {
        assertTrustedOrigin(req);

        const token = readRefreshToken(req);

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Not signed in",
            });
        }

        const issued = await rotateRefreshToken(token, {
            userAgent: req.get("user-agent"),
            ip: req.ip,
        });

        return res.status(200).json({
            success: true,
            message: "Session refreshed",
            data: sessionPayload(req, res, issued, publicUser),
        });
    } catch (error) {
        if (error.statusCode === 401) {
            clearRefreshCookie(res);
        }

        next(error);
    }
};

// Signs out this device. Works with an expired access token: the refresh
// token identifies the session; failing that, a valid access token does.
const logout = async (req, res, next) => {
    try {
        assertTrustedOrigin(req);

        const token = readRefreshToken(req);

        if (token) {
            await revokeByRefreshToken(token, "LOGOUT");
        } else if (req.user?.sid) {
            await revokeSession(req.user.sid, "LOGOUT", { userId: req.user.userId });
        }

        clearRefreshCookie(res);

        return res.status(200).json({
            success: true,
            message: "Signed out",
        });
    } catch (error) {
        next(error);
    }
};

const logoutAll = async (req, res, next) => {
    try {
        const count = await revokeAllSessions(req.user.userId, "LOGOUT_ALL");

        clearRefreshCookie(res);

        return res.status(200).json({
            success: true,
            message: "Signed out on all devices",
            data: { revoked: count },
        });
    } catch (error) {
        next(error);
    }
};

const getSessions = async (req, res, next) => {
    try {
        return res.status(200).json({
            success: true,
            data: await listSessions(req.user.userId, req.user.sid),
        });
    } catch (error) {
        next(error);
    }
};

const deleteSession = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!/^[a-f0-9]{24}$/i.test(id)) {
            return res.status(400).json({ success: false, message: "Invalid session id" });
        }

        const revoked = await revokeSession(id, "REVOKED_BY_USER", {
            userId: req.user.userId,
        });

        if (!revoked) {
            return res.status(404).json({ success: false, message: "Session not found" });
        }

        if (id === req.user.sid) {
            clearRefreshCookie(res);
        }

        return res.status(200).json({
            success: true,
            message: "Device signed out",
        });
    } catch (error) {
        next(error);
    }
};

const updatePassword = async (req, res, next) => {
    try {
        const validation = validatePasswordChange(req.body);

        if (!validation.isValid) {
            return validationFailed(res, validation.errors);
        }

        const issued = await changePassword(req.user.userId, req.body, deviceMeta(req));

        return res.status(200).json({
            success: true,
            message: "Password changed. You've been signed out on your other devices.",
            data: sessionPayload(req, res, issued, publicUser),
        });
    } catch (error) {
        next(error);
    }
};

const passwordResetRequest = async (req, res, next) => {
    try {
        const validation = validateResetRequest(req.body);

        if (!validation.isValid) {
            return validationFailed(res, validation.errors);
        }

        await requestPasswordReset(req.body);

        return res.status(200).json({
            success: true,
            message:
                "If an account exists for that email, we've sent a link to reset the password. It expires in 30 minutes.",
        });
    } catch (error) {
        next(error);
    }
};

const passwordResetConfirm = async (req, res, next) => {
    try {
        const validation = validateResetConfirm(req.body);

        if (!validation.isValid) {
            return validationFailed(res, validation.errors);
        }

        await confirmPasswordReset(req.body);
        clearRefreshCookie(res);

        return res.status(200).json({
            success: true,
            message: "Your password has been reset. Please sign in with your new password.",
        });
    } catch (error) {
        next(error);
    }
};

const getMe = async (req, res, next) => {
    try {
        const user = await getCurrentUser(req.user.userId);

        return res.status(200).json({
            success: true,
            message: "Authenticated user",
            data: user,
        });
    } catch (error) {
        next(error);
    }
};

// PUT /api/auth/preferences { preferredLanguage: "en" | "hi" | "te" }
// Any signed-in role.
const putPreferences = async (req, res, next) => {
    try {
        const validation = validatePreferences(req.body);

        if (!validation.isValid) {
            return validationFailed(res, validation.errors);
        }

        const user = await updatePreferences(req.user.userId, {
            preferredLanguage: req.body.preferredLanguage,
        });

        return res.status(200).json({
            success: true,
            message: "Preferences saved",
            data: { user },
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    register,
    putPreferences,
    login,
    refresh,
    logout,
    logoutAll,
    getSessions,
    deleteSession,
    updatePassword,
    passwordResetRequest,
    passwordResetConfirm,
    getMe,
};
