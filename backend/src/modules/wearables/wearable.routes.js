const express = require("express");
const rateLimit = require("express-rate-limit");

const {
    STATE_TTL_MS,
    listProviders,
    startConnect,
    handleCallback,
    listConnections,
    disconnect,
    receiveWebhook,
} = require("./wearable.service");
const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const { respondWith } = require("../../utils/respondWith");
const { logger } = require("../../utils/logger");

// Binds an OAuth flow to the browser that started it (see wearable.model
// OAuthState). Lax, so it is sent on the provider's top-level redirect
// back to us; scoped to this API path.
const BROWSER_COOKIE = "am_wearable_oauth";

const cookieOptions = () => {
    const secure = process.env.COOKIE_SECURE
        ? process.env.COOKIE_SECURE === "true"
        : process.env.NODE_ENV === "production";
    // Web app and API on different sites need SameSite=None (as for the
    // refresh cookie, REFRESH_COOKIE_SAMESITE=none; then Secure is required).
    const crossSite = (process.env.REFRESH_COOKIE_SAMESITE || "").toLowerCase() === "none";

    return {
        httpOnly: true,
        secure: secure || crossSite,
        sameSite: crossSite ? "none" : "lax",
        path: "/api/wearables",
    };
};

// Mounted at /api/wearables (after the JSON parser).
const router = express.Router();
const asPatient = [authenticate, authorizeRoles("PATIENT")];

// [{ provider, name, configured }]
router.get("/providers", asPatient, respondWith(() => listProviders()));

// [{ _id, provider, sourceName, status, lastSyncAt, readingsCount, ... }] (never tokens)
router.get("/connections", asPatient, respondWith((req) => listConnections(req.user.userId)));

router.delete("/connections/:id", asPatient, respondWith((req) => disconnect(req.user.userId, req.params.id)));

// -> { url } to open in the browser
router.post("/:provider/connect", asPatient, async (req, res, next) => {
    try {
        const { url, browserToken } = await startConnect(req.user.userId, req.params.provider);
        res.cookie(BROWSER_COOKIE, browserToken, { ...cookieOptions(), maxAge: STATE_TTL_MS });
        res.status(200).json({ success: true, data: { url } });
    } catch (error) {
        next(error);
    }
});

// The provider redirects the browser here; we redirect it on to the web
// app (/patient/health?connected=<provider> or ?error=<code>).
router.get("/:provider/callback", async (req, res, next) => {
    try {
        const target = await handleCallback(req.params.provider, req.query, req.cookies?.[BROWSER_COOKIE]);
        res.clearCookie(BROWSER_COOKIE, cookieOptions());
        res.redirect(302, target);
    } catch (error) {
        next(error);
    }
});

// Mounted at /api/wearables/webhooks BEFORE the JSON parser and the
// general rate limit: signatures are computed over the raw body, and
// providers send bursts from few addresses.
const webhookRouter = express.Router();

webhookRouter.use(
    rateLimit({
        windowMs: 60 * 1000,
        limit: Number(process.env.WEARABLE_WEBHOOK_RATE_LIMIT) || 600,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        skip: () => process.env.NODE_ENV === "test",
        message: { success: false, message: "Too many requests" },
    })
);

// Withings checks the callback URL with HEAD (and sometimes GET) when we
// subscribe.
webhookRouter.head("/:provider", (req, res) => res.status(200).end());
webhookRouter.get("/:provider", (req, res) => res.status(200).end());

webhookRouter.post(
    "/:provider",
    express.raw({ type: () => true, limit: "10mb" }),
    (req, res) => {
        let status;

        try {
            status = receiveWebhook(req.params.provider, req.body, req.headers);
        } catch (error) {
            logger.error("wearable webhook failed", { provider: req.params.provider, err: { name: error.name, message: error.message } });
            status = 500;
        }

        res.status(status).json({ success: status === 200 });
    }
);

module.exports = {
    wearablesRouter: router,
    wearableWebhookRouter: webhookRouter,
    BROWSER_COOKIE,
};
