require("dotenv").config();

const http = require("http");

const app = require("./app");
const { initSocket } = require("./config/socket");
const connectDatabase = require("./config/database");
const { startReminderScheduler } = require("./jobs/appointmentReminders");
const { startMedicationScheduler } = require("./jobs/medicationReminders");
const {
    startEmergencyEscalationScheduler,
} = require("./jobs/emergencyEscalation");
const { recoverStuckAnalyses } = require("./modules/reports/report.analysis");

const PORT = process.env.PORT || 5000;

const startServer = async () => {
    // Without a secret every token check fails (or, worse, uses a weak key).
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
        console.error(
            "❌ JWT_SECRET must be set and at least 32 characters long."
        );
        process.exit(1);
    }

    await connectDatabase();

    const server = http.createServer(app);

    initSocket(server);
    startReminderScheduler();
    startMedicationScheduler();
    // Moves unanswered SOS offers on to the next hospital.
    startEmergencyEscalationScheduler();
    recoverStuckAnalyses()
        .then((count) => count && console.log(`🔁 Re-queued ${count} report analyses`))
        .catch((error) => console.error("Analysis recovery failed:", error.message));

    server.listen(PORT, () => {
        console.log(`🚀 Arogya Mitra API running on port ${PORT}`);
        console.log(`📍 http://localhost:${PORT}`);
        console.log(`❤️  Health: http://localhost:${PORT}/api/health`);
        console.log(`🔌 Socket.IO enabled`);
    });

    const shutdown = (signal) => {
        console.log(`\n${signal} received. Shutting down gracefully...`);

        server.close(() => {
            console.log("Server closed.");
            process.exit(0);
        });
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
};

startServer();