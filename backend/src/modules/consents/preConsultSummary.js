// A one-glance briefing for a doctor before a consultation, assembled
// deterministically (no AI, DECISIONS D2) from only the parts of the record
// the patient's active grant covers. A section the grant doesn't cover is
// returned as null, so the UI can say "not shared" rather than "none".
const mongoose = require("mongoose");

const { AccessGrant, AccessLog } = require("./consent.model");
const Doctor = require("../doctors/doctor.model");
const Patient = require("../patients/patient.model");
const Appointment = require("../appointments/appointment.model");
const Prescription = require("../prescriptions/prescription.model");
const { MedicationSchedule } = require("../medications/medication.model");
const { computeAdherence } = require("../medications/medication.service");
const { summarizeVitals } = require("../vitals/vital.service");
const { VitalAlert } = require("../vitals/vital.model");
const { getTrendsForPatientId } = require("../reports/report.analysis");

const ADHERENCE_DAYS = 30;

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const readingOf = (latest) =>
    latest.systolic !== undefined && latest.systolic !== null
        ? `${latest.systolic}/${latest.diastolic}`
        : `${latest.value}`;

const getPreConsultSummary = async (doctorUserId, patientId, meta = {}) => {
    if (!mongoose.Types.ObjectId.isValid(patientId)) {
        throw httpError("Invalid patientId. Expected MongoDB ObjectId.", 400);
    }

    const doctor = await Doctor.findOne({ userId: doctorUserId }).select("_id");

    if (!doctor) {
        throw httpError("Doctor profile not found", 404);
    }

    const grant = await AccessGrant.findOne({
        doctorId: doctor._id,
        patientId,
        status: "ACTIVE",
        expiresAt: { $gt: new Date() },
    });

    if (!grant) {
        throw httpError("You do not have the patient's consent to view this record", 403);
    }

    const has = (scope) => grant.scopes.includes(scope);
    const patient = await Patient.findById(patientId);

    if (!patient) {
        throw httpError("Patient not found", 404);
    }

    const summary = {
        scopes: grant.scopes,
        generatedAt: new Date(),
        conditions: has("PROFILE")
            ? (patient.medicalHistory || []).map((entry) => ({
                condition: entry.condition,
                diagnosedDate: entry.diagnosedDate,
            }))
            : null,
        medicines: null,
        vitals: null,
        labs: null,
        lastVisit: null,
    };

    if (has("PRESCRIPTIONS")) {
        const [schedules, adherence] = await Promise.all([
            MedicationSchedule.find({ patientId, active: true, deletedAt: null }).lean(),
            computeAdherence(patientId, { days: ADHERENCE_DAYS }),
        ]);

        const percentFor = (schedule) => {
            const match = (adherence.medicines || []).find(
                (m) => String(m.scheduleId) === String(schedule._id) ||
                    (m.name === schedule.name && m.dosage === schedule.dosage)
            );
            return match && typeof match.percent === "number" ? match.percent : null;
        };

        summary.medicines = {
            days: ADHERENCE_DAYS,
            overallAdherencePercent:
                typeof adherence.overall?.percent === "number" ? adherence.overall.percent : null,
            items: schedules.map((schedule) => ({
                name: schedule.name,
                dosage: schedule.dosage,
                adherencePercent: percentFor(schedule),
            })),
        };
    }

    if (has("VITALS")) {
        const [series, openAlerts] = await Promise.all([
            summarizeVitals(patientId, { days: 30 }),
            VitalAlert.find({ patientId, status: "OPEN" }).sort({ createdAt: -1 }).limit(5).lean(),
        ]);

        summary.vitals = {
            latest: series
                .filter((s) => s.latest)
                .map((s) => ({
                    type: s.type,
                    reading: `${readingOf(s.latest)} ${s.unit}`,
                    measuredAt: s.latest.measuredAt,
                    sourceKind: s.latest.source?.kind,
                })),
            openAlerts: openAlerts.map((alert) => ({
                _id: alert._id,
                type: alert.type,
                severity: alert.severity,
                reading: alert.reading,
                measuredAt: alert.measuredAt,
            })),
        };
    }

    if (has("REPORTS")) {
        const trends = await getTrendsForPatientId(patientId);

        summary.labs = {
            outOfRange: trends
                .filter((trend) => ["HIGH", "LOW"].includes(trend.latest?.flag))
                .map((trend) => ({
                    code: trend.code,
                    displayName: trend.displayName,
                    value: trend.latest.value,
                    unit: trend.latest.unit,
                    flag: trend.latest.flag,
                    date: trend.latest.date,
                    change: trend.change,
                })),
        };
    }

    if (has("APPOINTMENTS")) {
        const visit = await Appointment.findOne({ patientId, status: "COMPLETED" })
            .sort({ appointmentDate: -1 })
            .lean();

        let diagnosis;

        if (visit && has("PRESCRIPTIONS")) {
            const prescription = await Prescription.findOne({ appointmentId: visit._id })
                .select("diagnosis")
                .lean();
            diagnosis = prescription?.diagnosis;
        }

        // false = shared but no completed visit yet (null means not shared).
        summary.lastVisit = visit
            ? {
                date: visit.appointmentDate,
                reason: visit.reason,
                doctorNotes: visit.doctorNotes,
                diagnosis,
            }
            : false;
    }

    await AccessLog.create({
        patientId,
        actorUserId: doctorUserId,
        actorRole: "DOCTOR",
        doctorId: doctor._id,
        grantId: grant._id,
        scopes: grant.scopes,
        action: "VIEW_SUMMARY",
        ip: meta.ip,
    });

    return summary;
};

module.exports = {
    getPreConsultSummary,
};
