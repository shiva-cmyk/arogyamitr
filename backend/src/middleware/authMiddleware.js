const { authenticateAccessToken } = require("../modules/auth/session.service");
const { applyActingFor } = require("./actingFor");

const bearerToken = (req) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return null;
    }

    return authHeader.slice("Bearer ".length).trim();
};

// Requires a valid, unexpired access token whose session is still live.
// Sets req.user = { userId, role, sid, jti }. When a guardian is acting for a
// dependant (see actingFor.js), req.user is the dependant and
// req.user.actorUserId the guardian; req.user.sid stays the guardian's
// session.
const authenticate = async (req, res, next) => {
    const token = bearerToken(req);

    if (!token) {
        return res.status(401).json({
            success: false,
            message: "Authentication token is required",
        });
    }

    try {
        const user = await authenticateAccessToken(token);

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired authentication token",
            });
        }

        req.user = applyActingFor(req, user);
        next();
    } catch (error) {
        next(error);
    }
};

// Sets req.user when a valid token is present; never rejects. Never applies
// acting-for: it serves session endpoints (logout) about the signed-in user.
const optionalAuthenticate = async (req, res, next) => {
    try {
        const token = bearerToken(req);

        if (token) {
            req.user = (await authenticateAccessToken(token)) || undefined;
        }

        next();
    } catch (error) {
        next(error);
    }
};

module.exports = {
    authenticate,
    optionalAuthenticate,
};
