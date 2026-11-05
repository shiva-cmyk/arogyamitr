const { MedicationSchedule, DoseLog } = require("../modules/medications/medication.model");
const { doseInstants, MISSED_AFTER_MS } = require("../modules/medications/medication.service");
const Patient = require("../modules/patients/patient.model");
const { notify } = require("../modules/notifications/notification.service");
const { notifyCaregiversOfMissedDoses } = require("../modules/caregivers/caregiver.notifications");
const { localDateOf, zonedToUtc } = require("../utils/zonedTime");
const { msg } = require("../i18n");

// Doses older than this when first seen (e.g. the server was down) are
// recorded as missed without a reminder.
const LOOKBACK_MS = 24 * 60 * 60 * 1000;
const BATCH = 500;
const MISSED_DOSES_FOR_CAREGIVER_ALERT = 2;

const isDuplicateKey = (error) => error?.code === 11000;

// Claims one dose by inserting its log. The unique (scheduleId,
// scheduledFor) index means exactly one server instance wins; a dose the
// patient already marked is never touched.
const claimDose = async (schedule, scheduledFor, status, now) => {
    try {
        const result = await DoseLog.updateOne(
            { scheduleId: schedule._id, scheduledFor },
            {
                $setOnInsert: {
                    patientId: schedule.patientId,
                    status,
                    reminderSentAt: status === "PENDING" ? now : null,
                },
            },
            { upsert: true }
        );

        return result.upsertedCount === 1;
    } catch (error) {
        if (isDuplicateKey(error)) return false;
        throw error;
    }
};

const remind = async (schedule, scheduledFor, time) => {
    const patient = await Patient.findById(schedule.patientId).select("userId").lean();

    await notify(patient?.userId, {
        type: "MEDICATION_REMINDER",
        // Medicine names, dosages and the doctor's instructions are data:
        // interpolated as written, never translated.
        title: schedule.dosage
            ? msg("medication.reminder.titleWithDosage", { medicine: schedule.name, dosage: schedule.dosage })
            : msg("medication.reminder.title", { medicine: schedule.name }),
        body: schedule.instructions
            ? msg("medication.reminder.bodyWithInstructions", { time, instructions: schedule.instructions })
            : msg("medication.reminder.body", { time }),
        priority: "HIGH",
        data: { scheduleId: schedule._id, scheduledFor },
    });
};

// One pass: remind each due dose once, then mark doses nobody answered
// within the grace window as MISSED and tell caregivers about bad days.
// Safe to run on several instances at once.
const runMedicationSweep = async (now = new Date()) => {
    let reminded = 0;
    let missed = 0;
    const missedPatients = new Map();
    const noteMissed = (patientId, scheduledFor, timeZone) => {
        const date = localDateOf(scheduledFor, timeZone || "Asia/Kolkata");
        missedPatients.set(`${patientId}|${date}`, { patientId, date, timeZone });
    };

    const lookbackStart = new Date(now.getTime() - LOOKBACK_MS);
    const cursor = MedicationSchedule.find({
        active: true,
        deletedAt: null,
        effectiveFrom: { $lte: now },
    })
        .lean()
        .cursor();

    for await (const schedule of cursor) {
        const from = new Date(Math.max(lookbackStart.getTime(), new Date(schedule.effectiveFrom).getTime()));
        const doses = doseInstants(schedule, from, now);

        if (doses.length === 0) continue;

        const known = new Set(
            (
                await DoseLog.find({
                    scheduleId: schedule._id,
                    scheduledFor: { $in: doses.map((d) => d.at) },
                })
                    .select("scheduledFor")
                    .lean()
            ).map((log) => log.scheduledFor.getTime())
        );

        for (const dose of doses) {
            if (known.has(dose.at.getTime())) continue;

            const overdue = now.getTime() - dose.at.getTime() >= MISSED_AFTER_MS;
            const claimed = await claimDose(schedule, dose.at, overdue ? "MISSED" : "PENDING", now);

            if (!claimed) continue;

            if (overdue) {
                missed += 1;
                noteMissed(schedule.patientId, dose.at, schedule.timeZone);
            } else {
                await remind(schedule, dose.at, dose.time);
                reminded += 1;
            }
        }
    }

    // Reminded but unanswered past the grace window. Each is flipped with a
    // guarded update so only one instance reports it.
    const cutoff = new Date(now.getTime() - MISSED_AFTER_MS);

    for (let i = 0; i < BATCH; i += 1) {
        const log = await DoseLog.findOneAndUpdate(
            { status: "PENDING", scheduledFor: { $lte: cutoff } },
            { $set: { status: "MISSED" } },
            { returnDocument: "after" }
        );

        if (!log) break;

        missed += 1;
        const schedule = await MedicationSchedule.findById(log.scheduleId).select("timeZone").lean();
        noteMissed(log.patientId, log.scheduledFor, schedule?.timeZone);
    }

    // Caregivers with VIEW_MEDICATIONS hear about a day with 2+ missed
    // doses, once per day.
    for (const { patientId, date, timeZone } of missedPatients.values()) {
        const tz = timeZone || "Asia/Kolkata";
        const dayStart = zonedToUtc(date, "00:00", tz);
        const dayEnd = new Date(dayStart.getTime() + 86400000);
        const count = await DoseLog.countDocuments({
            patientId,
            status: "MISSED",
            scheduledFor: { $gte: dayStart, $lt: dayEnd },
        });

        if (count >= MISSED_DOSES_FOR_CAREGIVER_ALERT) {
            await notifyCaregiversOfMissedDoses(patientId, date, count);
        }
    }

    return { reminded, missed };
};

const startMedicationScheduler = (intervalMs = 60 * 1000) => {
    const timer = setInterval(() => {
        runMedicationSweep().catch((error) =>
            console.error("Medication sweep failed:", error.message)
        );
    }, intervalMs);

    // Never keep the process alive just for reminders.
    timer.unref();

    return timer;
};

module.exports = {
    runMedicationSweep,
    startMedicationScheduler,
};
