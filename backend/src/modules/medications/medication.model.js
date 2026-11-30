const mongoose = require("mongoose");

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// One medicine a patient takes at fixed times of day. Dates and times are
// wall-clock values in the schedule's time zone (DECISIONS D8); dose
// instants are computed in UTC from them.
const medicationScheduleSchema = new mongoose.Schema(
    {
        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
        },

        name: { type: String, required: true, trim: true, maxlength: 200 },
        dosage: { type: String, trim: true, maxlength: 100 },
        route: { type: String, trim: true, maxlength: 50 },
        instructions: { type: String, trim: true, maxlength: 500 },

        timesOfDay: {
            type: [{ type: String, match: TIME_PATTERN }],
            validate: {
                validator: (times) => times.length >= 1 && times.length <= 8,
                message: "Between 1 and 8 dose times are required",
            },
        },

        timeZone: { type: String, default: "Asia/Kolkata" },

        // "YYYY-MM-DD" in timeZone; endDate is inclusive, null = no end.
        startDate: { type: String, required: true, match: DATE_PATTERN },
        endDate: { type: String, default: null, match: DATE_PATTERN },

        source: {
            kind: { type: String, enum: ["PRESCRIPTION", "MANUAL"], required: true },
            prescriptionId: { type: mongoose.Schema.Types.ObjectId, ref: "Prescription", default: null },
            medicineIndex: { type: Number, default: null },
        },

        // The doctor's original wording, kept for reference.
        frequencyText: { type: String, maxlength: 100 },
        durationText: { type: String, maxlength: 100 },

        // We could not read the frequency or duration confidently and used
        // a default; the patient should check it.
        needsReview: { type: Boolean, default: false },

        active: { type: Boolean, default: true },

        // PAUSED (by the patient), PRESCRIPTION_CANCELLED/COMPLETED, DELETED.
        inactiveReason: { type: String, default: null },

        // Doses before this instant are never reminded or marked missed:
        // set on creation, resume and time changes.
        effectiveFrom: { type: Date, required: true, default: Date.now },

        deletedAt: { type: Date, default: null },
    },
    {
        timestamps: true,
    }
);

medicationScheduleSchema.index({ patientId: 1, active: 1 });
medicationScheduleSchema.index({ "source.prescriptionId": 1 });
medicationScheduleSchema.index({ active: 1, deletedAt: 1 });

// What happened to one scheduled dose. PENDING means a reminder was sent
// and the patient has not answered yet; the reminder sweep turns it into
// MISSED after the grace period.
const DOSE_STATUSES = ["PENDING", "TAKEN", "SKIPPED", "MISSED"];

const doseLogSchema = new mongoose.Schema(
    {
        scheduleId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "MedicationSchedule",
            required: true,
        },

        patientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Patient",
            required: true,
        },

        scheduledFor: { type: Date, required: true },

        status: { type: String, enum: DOSE_STATUSES, required: true },

        takenAt: { type: Date, default: null },
        note: { type: String, trim: true, maxlength: 300 },

        reminderSentAt: { type: Date, default: null },

        // The user who recorded it (a guardian acting for a dependant).
        loggedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    },
    {
        timestamps: true,
    }
);

doseLogSchema.index({ scheduleId: 1, scheduledFor: 1 }, { unique: true });
doseLogSchema.index({ patientId: 1, scheduledFor: -1 });
doseLogSchema.index({ status: 1, scheduledFor: 1 });

module.exports = {
    TIME_PATTERN,
    DOSE_STATUSES,
    MedicationSchedule: mongoose.model("MedicationSchedule", medicationScheduleSchema),
    DoseLog: mongoose.model("DoseLog", doseLogSchema),
};
