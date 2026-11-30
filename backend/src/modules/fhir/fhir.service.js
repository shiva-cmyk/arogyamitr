const mongoose = require("mongoose");

const Patient = require("../patients/patient.model");
const Doctor = require("../doctors/doctor.model");
const Hospital = require("../hospitals/hospital.model");
const Prescription = require("../prescriptions/prescription.model");
const Report = require("../reports/report.model");
const Appointment = require("../appointments/appointment.model");
const { Vital } = require("../vitals/vital.model");
const { authorizeDoctorAccess } = require("../consents/consent.service");
const { DIAGNOSTIC_REPORT_TYPES } = require("./fhir.codes");
const {
    buildPrescriptionRecord,
    buildDiagnosticReportRecord,
    buildOPConsultRecord,
    buildWellnessRecord,
    buildCollection,
} = require("./fhir.mappers");

// Export types and the consent scope (DECISIONS D7) each one needs.
const TYPE_SCOPES = {
    prescriptions: "PRESCRIPTIONS",
    reports: "REPORTS",
    consultations: "APPOINTMENTS",
    wellness: "VITALS",
};
const TYPES = Object.keys(TYPE_SCOPES);

// Bounds so one request can't build an unbounded document.
const MAX_DOCUMENTS_PER_TYPE = 200;
const MAX_VITALS = 2000;
const DEFAULT_WELLNESS_DAYS = 30;
const MAX_WELLNESS_DAYS = 365;

const httpError = (message, statusCode, details) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    if (details) error.details = details;
    return error;
};

const parseQuery = ({ type = "all", days } = {}) => {
    const errors = {};

    if (type !== "all" && !TYPES.includes(type)) {
        errors.type = `type must be one of: ${[...TYPES, "all"].join(", ")}`;
    }

    let wellnessDays = DEFAULT_WELLNESS_DAYS;

    if (days !== undefined) {
        wellnessDays = Number(days);
        if (!Number.isInteger(wellnessDays) || wellnessDays < 1 || wellnessDays > MAX_WELLNESS_DAYS) {
            errors.days = `days must be a whole number from 1 to ${MAX_WELLNESS_DAYS}`;
        }
    }

    if (Object.keys(errors).length) {
        throw httpError("Validation failed", 400, errors);
    }

    return { types: type === "all" ? TYPES : [type], wellnessDays };
};

// ---------- Loading ----------

const patientShape = (patient) => ({
    _id: patient._id,
    name: patient.userId?.name,
    gender: patient.gender,
    dateOfBirth: patient.dateOfBirth,
    abha: patient.abha,
});

// Doctors and hospitals referenced by the records, keyed by id.
const loadParties = async (records) => {
    const doctorIds = [...new Set(records.map((r) => r.doctorId).filter(Boolean).map(String))];
    const hospitalIds = [...new Set(records.map((r) => r.hospitalId).filter(Boolean).map(String))];

    const [doctors, hospitals] = await Promise.all([
        Doctor.find({ _id: { $in: doctorIds } })
            .select("userId qualification licenseNumber hprId")
            .populate("userId", "name")
            .lean(),
        Hospital.find({ _id: { $in: hospitalIds } })
            .select("hospitalName registrationNumber hfrId phone email address")
            .lean(),
    ]);

    return {
        doctor: (id) => {
            const doctor = id && doctors.find((d) => String(d._id) === String(id));
            return doctor ? { ...doctor, name: doctor.userId?.name } : null;
        },
        hospital: (id) => (id && hospitals.find((h) => String(h._id) === String(id))) || null,
    };
};

const withParties = (record, parties) => ({
    ...record,
    doctor: parties.doctor(record.doctorId) || undefined,
    hospital: parties.hospital(record.hospitalId) || undefined,
});

const loaders = {
    prescriptions: async (patientId, context) => {
        const prescriptions = await Prescription.find({ patientId })
            .sort({ prescriptionDate: -1 })
            .limit(MAX_DOCUMENTS_PER_TYPE)
            .lean();
        const parties = await loadParties(prescriptions);

        return prescriptions.map((p) => buildPrescriptionRecord(withParties(p, parties), context));
    },

    reports: async (patientId, context) => {
        const reports = await Report.find({
            patientId,
            reportType: { $in: [...DIAGNOSTIC_REPORT_TYPES] },
        })
            .select("-analysis.extractedText -analysis.explanation -analysis.summary")
            .sort({ reportDate: -1 })
            .limit(MAX_DOCUMENTS_PER_TYPE)
            .lean();
        const parties = await loadParties(reports);

        return reports.map((r) => buildDiagnosticReportRecord(withParties(r, parties), context));
    },

    consultations: async (patientId, context) => {
        const appointments = await Appointment.find({ patientId, status: "COMPLETED" })
            .sort({ appointmentDate: -1 })
            .limit(MAX_DOCUMENTS_PER_TYPE)
            .lean();
        const prescriptions = await Prescription.find({
            appointmentId: { $in: appointments.map((a) => a._id) },
        }).lean();
        const parties = await loadParties([...appointments, ...prescriptions]);

        return appointments.map((appointment) => {
            const prescription = prescriptions.find(
                (p) => String(p.appointmentId) === String(appointment._id)
            );

            return buildOPConsultRecord(
                {
                    ...withParties(appointment, parties),
                    prescription: prescription ? withParties(prescription, parties) : undefined,
                },
                context
            );
        });
    },

    wellness: async (patientId, context) => {
        const to = context.generatedAt;
        const from = new Date(to.getTime() - context.wellnessDays * 86400000);
        const vitals = await Vital.find({ patientId, measuredAt: { $gte: from, $lte: to } })
            .sort({ measuredAt: -1 })
            .limit(MAX_VITALS)
            .lean();

        return vitals.length ? [buildWellnessRecord(vitals, { ...context, from, to })] : [];
    },
};

const buildExport = async (patient, types, { patientDetail, wellnessDays, generatedAt }) => {
    const context = {
        patient: patientShape(patient),
        patientDetail,
        wellnessDays,
        generatedAt,
    };

    const documents = [];

    for (const type of types) {
        documents.push(...(await loaders[type](patient._id, context)));
    }

    return buildCollection(documents, {
        key: `${patient._id}:${types.join(",")}:${patientDetail}`,
        generatedAt,
    });
};

// ---------- Public ----------

const exportForPatient = async (patientUserId, query) => {
    const { types, wellnessDays } = parseQuery(query);
    const patient = await Patient.findOne({ userId: patientUserId }).populate("userId", "name");

    if (!patient) {
        throw httpError("Patient profile not found", 404);
    }

    return buildExport(patient, types, {
        patientDetail: "full",
        wellnessDays,
        generatedAt: new Date(),
    });
};

// Includes only the record types the doctor's active grant covers. Each
// covered scope is checked and logged (action EXPORT_FHIR) through
// authorizeDoctorAccess, so the patient sees the export in their log.
const exportForDoctor = async (doctorUserId, patientId, query, meta = {}) => {
    if (!mongoose.Types.ObjectId.isValid(patientId)) {
        throw httpError("Invalid patientId. Expected MongoDB ObjectId.", 400);
    }

    const { types, wellnessDays } = parseQuery(query);
    const allowed = [];
    let profileShared = false;

    for (const type of types) {
        const grant = await authorizeDoctorAccess(doctorUserId, patientId, TYPE_SCOPES[type], {
            action: "EXPORT_FHIR",
            ip: meta.ip,
        });

        if (grant) {
            allowed.push(type);
            profileShared = profileShared || grant.scopes.includes("PROFILE");
        }
    }

    if (!allowed.length) {
        throw httpError("You do not have the patient's consent to export these records", 403);
    }

    const patient = await Patient.findById(patientId).populate("userId", "name");

    if (!patient) {
        throw httpError("Patient not found", 404);
    }

    return buildExport(patient, allowed, {
        patientDetail: profileShared ? "full" : "minimal",
        wellnessDays,
        generatedAt: new Date(),
    });
};

module.exports = {
    TYPES,
    TYPE_SCOPES,
    exportForPatient,
    exportForDoctor,
};
