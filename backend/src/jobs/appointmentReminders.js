const Appointment = require("../modules/appointments/appointment.model");
const Patient = require("../modules/patients/patient.model");
const { notify } = require("../modules/notifications/notification.service");
const { msg } = require("../i18n");

const HOUR_MS = 60 * 60 * 1000;

const WINDOWS = [
    {
        field: "reminder24hSentAt",
        withinMs: 24 * HOUR_MS,
        type: "REMINDER_24H",
        title: "appointment.reminder24h.title",
    },
    {
        field: "reminder1hSentAt",
        withinMs: HOUR_MS,
        type: "REMINDER_1H",
        title: "appointment.reminder1h.title",
    },
];

// Sends each due reminder exactly once. Every appointment is claimed with an
// atomic update before notifying, so several server instances can run this
// sweep at the same time without double-sending.
const runReminderSweep = async (now = new Date()) => {
    let sent = 0;

    for (const window of WINDOWS) {
        const due = {
            status: "CONFIRMED",
            appointmentDate: {
                $gt: now,
                $lte: new Date(now.getTime() + window.withinMs),
            },
            [window.field]: null,
        };

        // Bounded batch per sweep; the next sweep picks up any remainder.
        for (let i = 0; i < 500; i += 1) {
            const appointment = await Appointment.findOneAndUpdate(
                due,
                { $set: { [window.field]: now } },
                { returnDocument: "after" }
            );

            if (!appointment) {
                break;
            }

            const patient = await Patient.findById(appointment.patientId)
                .select("userId")
                .lean();

            await notify(patient?.userId, {
                type: window.type,
                title: msg(window.title),
                body: msg("appointment.reminder.body", { date: appointment.appointmentDate }),
                priority: "HIGH",
                data: { appointmentId: appointment._id },
            });

            sent += 1;
        }
    }

    return sent;
};

const startReminderScheduler = (intervalMs = 60 * 1000) => {
    const timer = setInterval(() => {
        runReminderSweep().catch((error) =>
            console.error("Reminder sweep failed:", error.message)
        );
    }, intervalMs);

    // Never keep the process alive just for reminders.
    timer.unref();

    return timer;
};

module.exports = {
    runReminderSweep,
    startReminderScheduler,
};
