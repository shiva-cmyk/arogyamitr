const crypto = require("node:crypto");
const express = require("express");
const mongoose = require("mongoose");

const { renderMetrics } = require("../utils/metrics");
const { activeSocketCount } = require("../config/socket");

const router = express.Router();

const tokenMatches = (provided, expected) => {
    const a = Buffer.from(String(provided));
    const b = Buffer.from(expected);

    return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const OPEN_EMERGENCY_STATUSES = [
    "REQUESTED",
    "HOSPITAL_ACCEPTED",
    "AMBULANCE_ASSIGNED",
    "AMBULANCE_DISPATCHED",
    "ARRIVING",
    "PATIENT_PICKED_UP",
    "HOSPITAL_ARRIVED",
];

// Prometheus scrape endpoint. Requires "Authorization: Bearer $METRICS_TOKEN";
// disabled entirely when METRICS_TOKEN is not set.
router.get("/", async (req, res, next) => {
    const expected = process.env.METRICS_TOKEN;

    if (!expected) {
        return res.status(404).json({ success: false, message: "Metrics are disabled" });
    }

    const header = req.get("authorization") || "";
    const provided = header.startsWith("Bearer ") ? header.slice(7) : "";

    if (!tokenMatches(provided, expected)) {
        return res.status(401).json({ success: false, message: "Invalid metrics token" });
    }

    try {
        let openEmergencies = NaN;

        if (mongoose.connection.readyState === 1) {
            const Emergency = require("../modules/emergencies/emergency.model");
            openEmergencies = await Emergency.countDocuments({
                status: { $in: OPEN_EMERGENCY_STATUSES },
            });
        }

        const memory = process.memoryUsage();

        res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
        res.status(200).send(
            renderMetrics({
                socket_connections_active: {
                    help: "Connected Socket.IO clients on this instance.",
                    value: activeSocketCount(),
                },
                emergencies_open: {
                    help: "SOS emergencies not yet completed or cancelled.",
                    value: openEmergencies,
                },
                mongodb_connected: {
                    help: "1 when the MongoDB connection is open.",
                    value: mongoose.connection.readyState === 1 ? 1 : 0,
                },
                process_uptime_seconds: {
                    help: "Seconds since the process started.",
                    value: Math.round(process.uptime()),
                },
                process_resident_memory_bytes: {
                    help: "Resident set size.",
                    value: memory.rss,
                },
                nodejs_heap_used_bytes: {
                    help: "V8 heap in use.",
                    value: memory.heapUsed,
                },
            })
        );
    } catch (error) {
        next(error);
    }
});

module.exports = router;
