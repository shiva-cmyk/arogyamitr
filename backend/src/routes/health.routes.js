const express = require("express");
const axios = require("axios");
const mongoose = require("mongoose");

const router = express.Router();

// Liveness: the process is up and serving HTTP.
router.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Arogya Mitra API is running",
        timestamp: new Date().toISOString(),
    });
});

const withTimeout = (promise, ms) =>
    Promise.race([
        promise,
        new Promise((_, reject) =>
            setTimeout(() => reject(new Error("timeout")), ms).unref()
        ),
    ]);

const checkDatabase = async () => {
    if (mongoose.connection.readyState !== 1) {
        return { status: "down" };
    }

    const started = Date.now();

    try {
        await withTimeout(mongoose.connection.db.admin().ping(), 2000);
        return { status: "ok", latencyMs: Date.now() - started };
    } catch {
        return { status: "down" };
    }
};

// The AI service only powers report reading, so it being unreachable makes
// the API degraded, never down.
const checkAiService = async () => {
    const started = Date.now();

    try {
        await axios.get(
            `${process.env.AI_SERVICE_URL || "http://127.0.0.1:8000"}/health`,
            { timeout: Number(process.env.AI_HEALTH_TIMEOUT_MS) || 2000 }
        );
        return { status: "ok", latencyMs: Date.now() - started };
    } catch {
        return { status: "degraded" };
    }
};

// Readiness: can this instance serve real traffic? 503 only when the
// database is unreachable, so load balancers stop routing to it.
router.get("/ready", async (req, res) => {
    const [database, aiService] = await Promise.all([checkDatabase(), checkAiService()]);

    const status =
        database.status !== "ok"
            ? "down"
            : aiService.status !== "ok"
                ? "degraded"
                : "ok";

    res.status(status === "down" ? 503 : 200).json({
        success: status !== "down",
        message: `API is ${status}`,
        data: {
            status,
            checks: { database, aiService },
            timestamp: new Date().toISOString(),
        },
    });
});

module.exports = router;
