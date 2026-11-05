// Enforces the retention periods in docs/SECURITY.md §5:
// - access-log entries are kept for 1 year (DPDP Rules 2025), then deleted;
// - an erased patient's de-identified clinical record is kept for 3 years
//   after their last consultation (IMC Regulations 2002, reg. 1.3.1), then
//   deleted.
// Records of active patients are never touched. Safe to run on several
// instances: every step is an idempotent delete.
const User = require("../modules/auth/auth.model");
const Patient = require("../modules/patients/patient.model");
const Appointment = require("../modules/appointments/appointment.model");
const Prescription = require("../modules/prescriptions/prescription.model");
const Emergency = require("../modules/emergencies/emergency.model");
const Consultation = require("../modules/consultations/consultation.model");
const Message = require("../modules/messages/message.model");
const { AccessLog } = require("../modules/consents/consent.model");
const { MedicationSchedule, DoseLog } = require("../modules/medications/medication.model");
const { logger } = require("../utils/logger");

const DAY_MS = 86400000;
const ACCESS_LOG_DAYS = 365;
const CLINICAL_RECORD_DAYS = 3 * 365;

const latestActivity = async (patientId) => {
    const [appointment, prescription, emergency] = await Promise.all([
        Appointment.findOne({ patientId }).sort({ appointmentDate: -1 }).select("appointmentDate").lean(),
        Prescription.findOne({ patientId }).sort({ prescriptionDate: -1 }).select("prescriptionDate").lean(),
        Emergency.findOne({ patientId }).sort({ createdAt: -1 }).select("createdAt").lean(),
    ]);

    const dates = [
        appointment?.appointmentDate,
        prescription?.prescriptionDate,
        emergency?.createdAt,
    ].filter(Boolean);

    return dates.length ? new Date(Math.max(...dates.map((d) => new Date(d).getTime()))) : null;
};

const runRetentionPurge = async (now = new Date()) => {
    const summary = { accessLogDeleted: 0, patientsPurged: 0 };

    const logCutoff = new Date(now.getTime() - ACCESS_LOG_DAYS * DAY_MS);
    summary.accessLogDeleted = (
        await AccessLog.deleteMany({ createdAt: { $lt: logCutoff } })
    ).deletedCount;

    // Only patients whose accounts were erased; their records were already
    // de-identified and are held purely for the legal retention period.
    const erasedUsers = await User.find({ deletedAt: { $ne: null }, role: "PATIENT" })
        .select("_id deletedAt")
        .lean();
    const recordCutoff = new Date(now.getTime() - CLINICAL_RECORD_DAYS * DAY_MS);

    for (const user of erasedUsers) {
        const patient = await Patient.findOne({ userId: user._id }).select("_id").lean();

        if (!patient) continue;

        const lastActivity = (await latestActivity(patient._id)) || user.deletedAt;

        if (lastActivity >= recordCutoff) continue;

        const appointmentIds = (
            await Appointment.find({ patientId: patient._id }).select("_id").lean()
        ).map((a) => a._id);
        const scheduleIds = (
            await MedicationSchedule.find({ patientId: patient._id }).select("_id").lean()
        ).map((s) => s._id);

        await Promise.all([
            Message.deleteMany({ appointmentId: { $in: appointmentIds } }),
            Consultation.deleteMany({ appointmentId: { $in: appointmentIds } }),
            DoseLog.deleteMany({ scheduleId: { $in: scheduleIds } }),
        ]);
        await Promise.all([
            Appointment.deleteMany({ patientId: patient._id }),
            Prescription.deleteMany({ patientId: patient._id }),
            Emergency.deleteMany({ patientId: patient._id }),
            MedicationSchedule.deleteMany({ patientId: patient._id }),
            AccessLog.deleteMany({ patientId: patient._id }),
        ]);

        summary.patientsPurged += 1;
    }

    return summary;
};

const startRetentionScheduler = (intervalMs = DAY_MS) => {
    const run = () =>
        runRetentionPurge()
            .then((summary) => logger.info("retention purge done", summary))
            .catch((error) => logger.error("retention purge failed", { err: error }));

    const timer = setInterval(run, intervalMs);
    timer.unref();
    setTimeout(run, 5 * 60 * 1000).unref();

    return timer;
};

module.exports = {
    ACCESS_LOG_DAYS,
    CLINICAL_RECORD_DAYS,
    runRetentionPurge,
    startRetentionScheduler,
};
