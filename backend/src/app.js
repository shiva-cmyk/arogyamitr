const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const authRoutes = require("./modules/auth/auth.routes");
const patientRoutes = require("./modules/patients/patient.routes");
const doctorRoutes = require("./modules/doctors/doctor.routes");
const hospitalRoutes = require("./modules/hospitals/hospital.routes");
const reportRoutes = require("./modules/reports/report.routes");
const prescriptionRoutes = require("./modules/prescriptions/prescription.routes");
const ambulanceRoutes = require("./modules/ambulances/ambulance.routes");
const appointmentRoutes = require("./modules/appointments/appointment.routes");
const messageRoutes = require("./modules/messages/message.routes");
const consultationRoutes = require("./modules/consultations/consultation.routes");
const emergencyRoutes = require("./modules/emergencies/emergency.routes");
const driverRoutes = require("./modules/drivers/driver.routes");
const healthRoutes = require("./routes/health.routes");
const metricsRoutes = require("./routes/metrics.routes");
const privacyRoutes = require("./modules/privacy/privacy.routes");
const { allowedOrigins } = require("./config/origins");
const { requestContextMiddleware } = require("./middleware/requestContext");
const {
    adminRouter,
    hospitalStaffRouter,
} = require("./modules/verification/verification.routes");
const {
    doctorDirectoryRouter,
    hospitalDirectoryRouter,
} = require("./modules/discovery/discovery.routes");
const {
    consentRouter,
    doctorPatientsRouter,
} = require("./modules/consents/consent.routes");
const notificationRoutes = require("./modules/notifications/notification.routes");
const {
    vitalsRouter,
    doctorVitalsRouter,
} = require("./modules/vitals/vital.routes");
const fhirRoutes = require("./modules/fhir/fhir.routes");
const abdmRoutes = require("./modules/abdm/abdm.routes");
const {
    medicationsRouter,
    doctorAdherenceRouter,
} = require("./modules/medications/medication.routes");
const caregiverRoutes = require("./modules/caregivers/caregiver.routes");
const {
    wearablesRouter,
    wearableWebhookRouter,
} = require("./modules/wearables/wearable.routes");
const { actingFor } = require("./middleware/actingFor");
const { errorHandler } = require("./middleware/errorHandler");

const app = express();

// Behind a load balancer / reverse proxy, set TRUST_PROXY (e.g. "1" for one
// hop) so req.ip, rate limits and Secure cookies see the real client.
if (process.env.TRUST_PROXY) {
    const hops = Number(process.env.TRUST_PROXY);
    app.set("trust proxy", Number.isNaN(hops) ? process.env.TRUST_PROXY : hops);
}

app.disable("x-powered-by");

// Request id, structured access log and metrics (see utils/logger.js).
app.use(requestContextMiddleware);

// Human-friendly request lines in local development only; production logs
// are the JSON lines written by requestContextMiddleware.
if (process.env.NODE_ENV === "development" && process.env.LOG_FORMAT === "morgan") {
    app.use(morgan("dev"));
}

// Security headers. This is a JSON API: it never serves pages, so its CSP
// forbids everything and nothing may frame it.
app.use(
    helmet({
        contentSecurityPolicy: {
            useDefaults: false,
            directives: {
                defaultSrc: ["'none'"],
                frameAncestors: ["'none'"],
                baseUri: ["'none'"],
                formAction: ["'none'"],
            },
        },
        // Report files are fetched cross-origin by the web app (CORS).
        crossOriginResourcePolicy: { policy: "same-site" },
        referrerPolicy: { policy: "no-referrer" },
    })
);

app.use((req, res, next) => {
    res.setHeader(
        "Permissions-Policy",
        "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
    );

    // API responses carry personal and health data: never cache them in
    // browsers, proxies or CDNs.
    if (req.path.startsWith("/api")) {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Pragma", "no-cache");
    }

    next();
});

// CORS
app.use(
    cors({
        origin: allowedOrigins(),
        credentials: true,
        exposedHeaders: ["X-Request-Id", "Content-Disposition"],
    })
);

// Wearable provider webhooks need the raw body (signatures) and must not
// count against the per-IP API limit; they have their own (see the router).
app.use("/api/wearables/webhooks", wearableWebhookRouter);

// Request parsing
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Cookies
app.use(cookieParser());

// Health and metrics are polled by infrastructure, so they sit before the
// per-IP rate limits.
app.use("/api/health", healthRoutes);
app.use("/api/metrics", metricsRoutes);

// Rate limiting. Limits are per IP per 15 minutes and can be tuned via env.
// Disabled in automated tests, which make many requests from one address.
const createLimiter = (limit, message, skip = () => false, options = {}) =>
    rateLimit({
        windowMs: 15 * 60 * 1000,
        limit,
        ...options,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        skip: (req) => process.env.NODE_ENV === "test" || skip(req),
        message: { success: false, message },
    });

// Raising an SOS must never be refused by the general limit.
const isSosRequest = (req) =>
    req.method === "POST" && req.originalUrl.split("?")[0] === "/api/emergencies";

const apiLimiter = createLimiter(
    Number(process.env.API_RATE_LIMIT) || 300,
    "Too many requests. Please try again later.",
    isSosRequest
);

// Stricter limit on credential endpoints to slow down password guessing.
// Only failed attempts count, so people who sign in correctly are never
// locked out.
const authLimiter = createLimiter(
    Number(process.env.AUTH_RATE_LIMIT) || 10,
    "Too many login attempts. Please try again in 15 minutes.",
    () => false,
    { skipSuccessfulRequests: true }
);

// Password reset emails: every request counts, so the endpoint can't be
// used to flood someone's inbox.
const resetLimiter = createLimiter(
    Number(process.env.PASSWORD_RESET_RATE_LIMIT) || 5,
    "Too many password reset requests. Please try again in 15 minutes."
);

app.use("/api", apiLimiter);
app.use(
    ["/api/auth/login", "/api/auth/register", "/api/auth/password"],
    authLimiter
);
app.use("/api/auth/password-reset", resetLimiter);

// A guardian may act for a dependant (X-Acting-For) on these patient
// routes only; everywhere else the header is ignored. See
// middleware/actingFor.js and the README.
const ACTING_FOR_ROUTES = [
    "/api/patients",
    "/api/appointments",
    "/api/reports",
    "/api/prescriptions",
    "/api/vitals",
    "/api/medications",
    "/api/emergencies",
    "/api/consents",
    "/api/wearables",
];
app.use(ACTING_FOR_ROUTES, actingFor);

// (Health and metrics are mounted above, before the rate limits.)

// Authentication
app.use("/api/auth", authRoutes);
app.use("/api/privacy", privacyRoutes);
app.use("/api/patients", patientRoutes);
// Profile and staff routes first, so "/profile" and "/doctors" are not
// mistaken for an id by the public directory's "/:id".
app.use("/api/doctors", doctorRoutes);
app.use("/api/doctors", doctorPatientsRouter);
app.use("/api/doctors", doctorVitalsRouter);
app.use("/api/doctors", doctorAdherenceRouter);
app.use("/api/doctors", doctorDirectoryRouter);
app.use("/api/hospitals", hospitalStaffRouter);
app.use("/api/hospitals", hospitalRoutes);
app.use("/api/hospitals", hospitalDirectoryRouter);
app.use("/api/admin", adminRouter);
app.use("/api/consents", consentRouter);
app.use("/api/notifications", notificationRoutes);
app.use("/api/vitals", vitalsRouter);
app.use("/api/medications", medicationsRouter);
app.use("/api/caregivers", caregiverRoutes);
app.use("/api/wearables", wearablesRouter); // Cloud wearable accounts (D18)
app.use("/api/devices", require("./modules/devices/device.routes")); // Mobile push tokens

app.use("/api/appointments", appointmentRoutes);
app.use("/api/appointments", messageRoutes);
app.use("/api/consultations", consultationRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/prescriptions", prescriptionRoutes);

app.use("/api/emergencies", emergencyRoutes);

// Interoperability: FHIR R4 export and ABDM (ABHA) linking.
app.use("/api/fhir", fhirRoutes);
app.use("/api/abdm", abdmRoutes);


app.use("/api/ambulances", ambulanceRoutes);
app.use("/api/driver", driverRoutes);


// Retired on 24 Nov 2026 with the owner's approval (DECISIONS D3): reports
// live at /api/reports. Old clients get a clear answer rather than a 404;
// existing records were copied over by the start-up migration.
app.use("/api/medical-reports", (req, res) => {
    res.setHeader("Link", '</api/reports>; rel="successor-version"');
    res.status(410).json({
        success: false,
        message: "This endpoint has been retired. Use /api/reports instead.",
    });
});



// 404 handler
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: `Route not found: ${req.method} ${req.originalUrl}`,
    });
});

// Centralized error handler
app.use(errorHandler);

module.exports = app;