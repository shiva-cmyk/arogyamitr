const { processDueErasures } = require("../modules/privacy/privacy.service");
const { logger } = require("../utils/logger");

// Runs account erasures whose cooling-off period has ended. Hourly is
// plenty: the promise to users is "after 7 days", not to the minute.
const startErasureScheduler = (intervalMs = 60 * 60 * 1000) => {
    const run = () =>
        processDueErasures().catch((error) =>
            logger.error("erasure sweep failed", { err: error })
        );

    const timer = setInterval(run, intervalMs);
    timer.unref();

    // Also once shortly after start-up.
    setTimeout(run, 30 * 1000).unref();

    return timer;
};

module.exports = {
    startErasureScheduler,
};
