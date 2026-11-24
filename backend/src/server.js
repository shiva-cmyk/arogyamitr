require("dotenv").config();

const http = require("http");
const mongoose = require("mongoose");

const app = require("./app");
const { initSocket, closeSocketServer } = require("./config/socket");
const connectDatabase = require("./config/database");
const { startReminderScheduler } = require("./jobs/appointmentReminders");
const { startErasureScheduler } = require("./jobs/privacyErasure");
const { startRetentionScheduler } = require("./jobs/retentionPurge");
const { startMedicationScheduler } = require("./jobs/medicationReminders");
const { startWearableScheduler } = require("./jobs/wearableSync");
const {
    startEmergencyEscalationScheduler,
} = require("./jobs/emergencyEscalation");
const { recoverStuckAnalyses } = require("./modules/reports/report.analysis");
const { migrateLegacyMedicalReports } = require("./modules/reports/legacyMigration");
const { assertEncryptionConfigured } = require("./security/fieldEncryption");
const { assertEmailConfigured } = require("./services/email");
const { logger } = require("./utils/logger");

const PORT = process.env.PORT || 5000;
const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10000;

const fail = (message, error) => {
    logger.error(message, error ? { err: error } : undefined);
    process.exit(1);
};

const startServer = async () => {
    // Without a secret every token check fails (or, worse, uses a weak key).
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
        fail("JWT_SECRET must be set and at least 32 characters long.");
    }

    // Production refuses to start without a field-encryption key.
    try {
        assertEncryptionConfigured();
        assertEmailConfigured();
    } catch (error) {
        fail(error.message);
    }

    await connectDatabase();

    const server = http.createServer(app);

    initSocket(server);
    // Every scheduler's timer is cleared on graceful shutdown.
    const timers = [
        startReminderScheduler(),
        startMedicationScheduler(),
        // Moves unanswered SOS offers on to the next hospital.
        startEmergencyEscalationScheduler(),
        startErasureScheduler(),
        // Deletes data whose legal retention period has ended.
        startRetentionScheduler(),
        // Polls cloud wearable accounts whose webhooks went quiet.
        startWearableScheduler(),
    ];

    recoverStuckAnalyses()
        .then((count) => count && logger.info("re-queued report analyses", { count }))
        .catch((error) => logger.error("analysis recovery failed", { err: error }));

    // Copies any records left in the retired /api/medical-reports module
    // into /api/reports (idempotent; DECISIONS D3).
    migrateLegacyMedicalReports({ log: (line) => logger.warn(line) })
        .then((result) => result.migrated && logger.info("migrated legacy medical reports", result))
        .catch((error) => logger.error("legacy report migration failed", { err: error }));

    server.listen(PORT, () => {
        logger.info("Arogya Mitra API listening", {
            port: Number(PORT),
            url: `http://localhost:${PORT}`,
            env: process.env.NODE_ENV || "development",
        });
    });

    let shuttingDown = false;

    // Stop taking new work, let in-flight requests finish, then close
    // sockets and the database. Forced exit if it takes too long.
    const shutdown = async (signal) => {
        if (shuttingDown) {
            return;
        }
        shuttingDown = true;

        logger.info("shutting down", { signal });

        setTimeout(() => {
            logger.error("graceful shutdown timed out; forcing exit");
            process.exit(1);
        }, SHUTDOWN_TIMEOUT_MS).unref();

        timers.forEach((timer) => clearInterval(timer));

        try {
            await closeSocketServer();
            await new Promise((resolve) => server.close(resolve));
            server.closeAllConnections?.();
            await mongoose.disconnect();
            logger.info("shutdown complete");
            process.exit(0);
        } catch (error) {
            logger.error("error during shutdown", { err: error });
            process.exit(1);
        }
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));

    return { server, shutdown };
};

process.on("unhandledRejection", (reason) => {
    logger.error("unhandled promise rejection", { err: reason });
});

module.exports = startServer();
