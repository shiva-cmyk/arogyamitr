// Fallback for cloud wearables (DECISIONS D18): polls Withings accounts
// that have not synced for WITHINGS_POLL_HOURS (default 6; webhooks are
// the main path) and removes connections abandoned half-way (24 h).
// Safe on several instances: each sync takes a per-connection lease.
const { runWearableSweep } = require("../modules/wearables/wearable.service");
const { logger } = require("../utils/logger");

const startWearableScheduler = (intervalMs = (Number(process.env.WEARABLE_SWEEP_MINUTES) || 15) * 60 * 1000) => {
    const timer = setInterval(() => {
        runWearableSweep()
            .then((summary) => (summary.polled || summary.pendingRemoved) && logger.info("wearable sweep done", summary))
            .catch((error) => logger.error("wearable sweep failed", { err: { name: error.name, code: error.code } }));
    }, intervalMs);

    timer.unref();
    return timer;
};

module.exports = {
    startWearableScheduler,
};
