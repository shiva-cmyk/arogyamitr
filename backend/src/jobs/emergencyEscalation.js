const Emergency = require("../modules/emergencies/emergency.model");
const {
    findNextHospital,
    offerToHospital,
    routeToNearestHospital,
} = require("../modules/emergencies/emergency.service");

// An SOS left UNROUTED this long (routing crashed, server restarted between
// saving and routing) is routed by the sweep.
const UNROUTED_GRACE_MS = 10 * 1000;

// While no hospital is available, look again this often for one that has
// come online or started accepting emergencies again.
const NO_HOSPITAL_RESCAN_MS = 60 * 1000;

const BATCH_LIMIT = 200;

// Runs `step` for each emergency matching `filter`, one at a time. Each
// step is an atomic, guarded transition (see offerToHospital), so several
// server instances can sweep at once: for any emergency exactly one wins and
// the others get a 409, which is skipped. Ids already handled in this sweep
// are excluded so a failing emergency can't stall the loop.
const forEachDue = async (filter, sort, step) => {
    const seen = [];
    let changed = 0;

    while (seen.length < BATCH_LIMIT) {
        const emergency = await Emergency.findOne({
            ...filter,
            _id: { $nin: seen },
        }).sort(sort);

        if (!emergency) {
            break;
        }

        seen.push(emergency._id);

        try {
            if (await step(emergency)) {
                changed += 1;
            }
        } catch (error) {
            if (error.statusCode !== 409) {
                console.error(
                    `Escalating emergency ${emergency._id} failed:`,
                    error.message
                );
            }
        }
    }

    return changed;
};

// One pass of the emergency escalation job:
//  1. offers nobody answered in time move to the next nearest hospital
//     (recorded as TIMED_OUT, widening the radius once nearer ones are out);
//  2. SOS requests that were never routed get routed;
//  3. SOS requests with no hospital available are re-checked periodically.
// Returns how many emergencies changed in each category.
const runEmergencyEscalationSweep = async (now = new Date()) => {
    const timedOut = await forEachDue(
        {
            status: "REQUESTED",
            routingStatus: "AWAITING_HOSPITAL",
            offerExpiresAt: { $ne: null, $lte: now },
        },
        { offerExpiresAt: 1 },
        async (emergency) => {
            await routeToNearestHospital(emergency, {
                outcome: "TIMED_OUT",
                now,
            });
            return true;
        }
    );

    const unrouted = await forEachDue(
        {
            status: "REQUESTED",
            routingStatus: "UNROUTED",
            createdAt: { $lte: new Date(now.getTime() - UNROUTED_GRACE_MS) },
        },
        { createdAt: 1 },
        async (emergency) => {
            await routeToNearestHospital(emergency, { now });
            return true;
        }
    );

    const rescanned = await forEachDue(
        {
            status: "REQUESTED",
            routingStatus: "NO_HOSPITAL_AVAILABLE",
            $or: [
                { lastRoutedAt: null },
                {
                    lastRoutedAt: {
                        $lte: new Date(now.getTime() - NO_HOSPITAL_RESCAN_MS),
                    },
                },
            ],
        },
        { lastRoutedAt: 1 },
        async (emergency) => {
            const candidate = await findNextHospital(emergency);

            if (!candidate) {
                // Still nothing: just note the check, without re-notifying.
                await Emergency.updateOne(
                    {
                        _id: emergency._id,
                        status: "REQUESTED",
                        routingStatus: "NO_HOSPITAL_AVAILABLE",
                    },
                    { $set: { lastRoutedAt: now } }
                );
                return false;
            }

            await offerToHospital(emergency, candidate, { now });
            return true;
        }
    );

    return { timedOut, unrouted, rescanned };
};

const startEmergencyEscalationScheduler = (intervalMs = 10 * 1000) => {
    let running = false;

    const timer = setInterval(async () => {
        // A slow sweep must not overlap the next one on this instance.
        if (running) {
            return;
        }

        running = true;

        try {
            await runEmergencyEscalationSweep();
        } catch (error) {
            console.error("Emergency escalation sweep failed:", error.message);
        } finally {
            running = false;
        }
    }, intervalMs);

    timer.unref();

    return timer;
};

module.exports = {
    runEmergencyEscalationSweep,
    startEmergencyEscalationScheduler,
};
