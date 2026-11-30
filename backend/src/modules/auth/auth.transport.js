// How refresh tokens travel between the API and each kind of client.
//
// Browsers: an httpOnly, SameSite=Strict cookie scoped to /api/auth, so page
// scripts can never read it and other sites can never send it.
// Native apps (header "X-Client: mobile"): the refresh token is returned in
// the JSON body and sent back as { refreshToken } in the body; the app keeps
// it in the platform keystore (Keychain / Android Keystore).
const { allowedOrigins } = require("../../config/origins");
const { refreshTtlSeconds } = require("./session.service");

const isProduction = () => process.env.NODE_ENV === "production";

// The __Secure- prefix makes browsers refuse the cookie over plain HTTP.
const cookieName = () => (cookieSecure() ? "__Secure-am_refresh" : "am_refresh");

const cookieSecure = () =>
    process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : isProduction();

const cookieOptions = () => ({
    httpOnly: true,
    secure: cookieSecure(),
    // "strict" by default. Set REFRESH_COOKIE_SAMESITE=none only if the web
    // app and API live on different sites (then COOKIE_SECURE must be true).
    sameSite: (process.env.REFRESH_COOKIE_SAMESITE || "strict").toLowerCase(),
    path: "/api/auth",
});

const isMobileClient = (req) =>
    String(req.get("x-client") || "").toLowerCase() === "mobile";

const clientType = (req) => (isMobileClient(req) ? "mobile" : "web");

const readRefreshToken = (req) =>
    isMobileClient(req)
        ? req.body?.refreshToken
        : req.cookies?.[cookieName()];

const setRefreshCookie = (res, refreshToken) => {
    res.cookie(cookieName(), refreshToken, {
        ...cookieOptions(),
        maxAge: refreshTtlSeconds() * 1000,
    });
};

const clearRefreshCookie = (res) => {
    res.clearCookie(cookieName(), cookieOptions());
};

// Cookie-authenticated endpoints additionally refuse requests from origins
// that aren't ours (defence in depth on top of SameSite).
const assertTrustedOrigin = (req) => {
    if (isMobileClient(req)) {
        return;
    }

    const origin = req.get("origin");

    if (origin && !allowedOrigins().includes(origin)) {
        const error = new Error("Request origin not allowed");
        error.statusCode = 403;
        throw error;
    }
};

// Builds the response body for login/refresh/password change and sets the
// cookie for browsers. `data.token` stays the access token for every client.
const sessionPayload = (req, res, { user, accessToken, expiresIn, refreshToken }, publicUser) => {
    const data = {
        token: accessToken,
        tokenType: "Bearer",
        expiresIn,
        user: publicUser(user),
    };

    if (refreshToken) {
        if (isMobileClient(req)) {
            data.refreshToken = refreshToken;
        } else {
            setRefreshCookie(res, refreshToken);
        }
    }

    return data;
};

module.exports = {
    cookieName,
    cookieOptions,
    isMobileClient,
    clientType,
    readRefreshToken,
    setRefreshCookie,
    clearRefreshCookie,
    assertTrustedOrigin,
    sessionPayload,
};
