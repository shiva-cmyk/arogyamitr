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

const emergencyRoutes = require("./modules/emergencies/emergency.routes");
const healthRoutes = require("./routes/health.routes");
const { errorHandler } = require("./middleware/errorHandler");

const app = express();

// Security
app.use(helmet());

// CORS
app.use(
    cors({
        origin: process.env.CLIENT_URL || "http://localhost:5173",
        credentials: true,
    })
);

// Request parsing
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Cookies
app.use(cookieParser());

// Logging
if (process.env.NODE_ENV !== "test") {
    app.use(morgan("dev"));
}

// Basic rate limiting
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: "draft-8",
    legacyHeaders: false,
});

app.use("/api", apiLimiter);

/// Health check
app.use("/api/health", healthRoutes);

// Authentication
app.use("/api/auth", authRoutes);
app.use("/api/patients", patientRoutes);
app.use("/api/doctors", doctorRoutes);
app.use("/api/hospitals", hospitalRoutes);

app.use("/api/appointments", appointmentRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/prescriptions", prescriptionRoutes);
app.use("/api/emergencies", emergencyRoutes);


app.use("/api/ambulances", ambulanceRoutes);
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