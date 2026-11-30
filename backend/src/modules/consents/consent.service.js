const mongoose = require("mongoose");

const { SCOPES, AccessGrant, AccessLog } = require("./consent.model");
const Patient = require("../patients/patient.model");
const Doctor = require("../doctors/doctor.model");
const Appointment = require("../appointments/appointment.model");
const Prescription = require("../prescriptions/prescription.model");
const Report = require("../reports/report.model");
const { getTrendsForPatientId } = require("../reports/report.analysis");
const { recordsShared } = require("../notifications/notification.triggers");

const DEFAULT_DURATION_DAYS = 30;
const MAX_DURATION_DAYS = 365;

// What a doctor gets when a patient ticks "share my records" while booking.
const APPOINTMENT_SCOPES = ["PROFILE", "REPORTS", "PRESCRIPTIONS", "APPOINTMENTS"];

const httpError = (message, statusCode, details) => {
    const error = new Error(message);
    error.statusCode = statusCode;

    if (details) {
        error.details = details;
    }

    return error;
};

const assertObjectId = (id, name) => {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw httpError(`Invalid ${name}. Expected MongoDB ObjectId.`, 400);
    }
};

const getPatientOrThrow = async (userId) => {
    const patient = await Patient.findOne({ userId });

    if (!patient) {
        throw httpError("Patient profile not found", 404);
    }

    return patient;
};

const getDoctorOrThrow = async (userId) => {
    const doctor = await Doctor.findOne({ userId });

    if (!doctor) {
        throw httpError("Doctor profile not found", 404);
    }

    return doctor;
};

const activeGrantFilter = (now = new Date()) => ({
    status: "ACTIVE",
    expiresAt: { $gt: now },
});

const validateGrantInput = ({ doctorId, scopes, durationDays, purpose }) => {
    const errors = {};

    if (!mongoose.Types.ObjectId.isValid(doctorId)) {
        errors.doctorId = "A valid doctorId is required";
    }

    if (
        !Array.isArray(scopes) ||
        scopes.length === 0 ||
        !scopes.every((scope) => SCOPES.includes(scope))
    ) {
        errors.scopes = `Scopes must be a non-empty list of: ${SCOPES.join(", ")}`;
    }

    if (
        durationDays !== undefined &&
        (!Number.isInteger(durationDays) ||
            durationDays < 1 ||
            durationDays > MAX_DURATION_DAYS)
    ) {
        errors.durationDays = `Duration must be 1-${MAX_DURATION_DAYS} days`;
    }

    if (
        purpose !== undefined &&
        (typeof purpose !== "string" || purpose.length > 300)
    ) {
        errors.purpose = "Purpose must be a string of at most 300 characters";
    }

    if (Object.keys(errors).length > 0) {
        throw httpError("Validation failed", 400, errors);
    }
};

// Creates a grant, or widens and extends the patient's existing active
// grant for the same doctor, so there is one grant per doctor to manage.
const upsertGrant = async ({
    patientId,
    doctorId,
    scopes,
    durationDays = DEFAULT_DURATION_DAYS,
    purpose,
    createdVia = "PATIENT",
    appointmentId = null,
}) => {
    const expiresAt = new Date(Date.now() + durationDays * 86400000);

    const existing = await AccessGrant.findOne({
        patientId,
        doctorId,
        ...activeGrantFilter(),
    });

    if (existing) {
        existing.scopes = [...new Set([...existing.scopes, ...scopes])];
        existing.expiresAt =
            existing.expiresAt > expiresAt ? existing.expiresAt : expiresAt;

        if (purpose) {
            existing.purpose = purpose.trim();
        }

        return existing.save();
    }

    return AccessGrant.create({
        patientId,
        doctorId,
        scopes,
        expiresAt,
        purpose: purpose?.trim() || undefined,
        createdVia,
        appointmentId,
    });
};

// ---------- Patient ----------

const grantAccess = async (patientUserId, input) => {
    validateGrantInput(input);

    const patient = await getPatientOrThrow(patientUserId);
    const doctor = await Doctor.findOne({
        _id: input.doctorId,
        isVerified: true,
    });

    if (!doctor) {
        throw httpError("Doctor not found or not verified", 404);
    }

    const grant = await upsertGrant({
        patientId: patient._id,
        doctorId: doctor._id,
        scopes: input.scopes,
        durationDays: input.durationDays,
        purpose: input.purpose,
    });

    await recordsShared(grant);

    return grant;
};

const shareRecordsForAppointment = async (appointment) => {
    const grant = await upsertGrant({
        patientId: appointment.patientId,
        doctorId: appointment.doctorId,
        scopes: APPOINTMENT_SCOPES,
        createdVia: "APPOINTMENT",
        appointmentId: appointment._id,
        purpose: "Appointment consultation",
    });

    await recordsShared(grant);

    return grant;
};

const listGrants = async (patientUserId) => {
    const patient = await getPatientOrThrow(patientUserId);

    const grants = await AccessGrant.find({ patientId: patient._id })
        .populate({
            path: "doctorId",
            select: "specialization hospitalId userId",
            populate: [
                { path: "userId", select: "name" },
                { path: "hospitalId", select: "hospitalName" },
            ],
        })
        .sort({ createdAt: -1 })
        .lean();

    const now = new Date();

    // "EXPIRED" is derived, so the stored record never goes stale.
    return grants.map((grant) => ({
        ...grant,
        effectiveStatus:
            grant.status === "ACTIVE" && grant.expiresAt <= now
                ? "EXPIRED"
                : grant.status,
    }));
};

const revokeGrant = async (patientUserId, grantId) => {
    assertObjectId(grantId, "grantId");

    const patient = await getPatientOrThrow(patientUserId);

    const grant = await AccessGrant.findOneAndUpdate(
        { _id: grantId, patientId: patient._id, status: "ACTIVE" },
        { $set: { status: "REVOKED", revokedAt: new Date() } },
        { returnDocument: "after" }
    );

    if (!grant) {
        throw httpError("Active grant not found", 404);
    }

    return grant;
};

const getAccessLog = async (patientUserId, { page, limit } = {}) => {
    const patient = await getPatientOrThrow(patientUserId);
    const pageSize = Math.min(100, Math.max(1, Number(limit) || 50));
    const pageNumber = Math.max(1, Number(page) || 1);

    return AccessLog.find({ patientId: patient._id })
        .populate({
            path: "doctorId",
            select: "specialization userId",
            populate: { path: "userId", select: "name" },
        })
        // Caregivers have no doctor profile; show who they are.
        .populate("actorUserId", "name")
        .select("-ip")
        .sort({ createdAt: -1 })
        .skip((pageNumber - 1) * pageSize)
        .limit(pageSize);
};

// ---------- Doctor ----------

const listDoctorPatients = async (doctorUserId) => {
    const doctor = await getDoctorOrThrow(doctorUserId);

    return AccessGrant.find({ doctorId: doctor._id, ...activeGrantFilter() })
        .populate({
            path: "patientId",
            select: "gender dateOfBirth bloodGroup userId",
            populate: { path: "userId", select: "name" },
        })
        .select("patientId scopes expiresAt purpose")
        .sort({ updatedAt: -1 });
};

// Returns only the sections the patient's active grant allows, and records
// the access in the patient's log.
const getPatientRecordForDoctor = async (doctorUserId, patientId, meta = {}) => {
    assertObjectId(patientId, "patientId");

    const doctor = await getDoctorOrThrow(doctorUserId);

    const grant = await AccessGrant.findOne({
        doctorId: doctor._id,
        patientId,
        ...activeGrantFilter(),
    });

    if (!grant) {
        throw httpError(
            "You do not have the patient's consent to view this record",
            403
        );
    }

    const has = (scope) => grant.scopes.includes(scope);
    const record = {
        grant: {
            _id: grant._id,
            scopes: grant.scopes,
            expiresAt: grant.expiresAt,
            purpose: grant.purpose,
        },
    };

    const patient = await Patient.findById(patientId).populate(
        "userId",
        "name"
    );

    if (!patient) {
        throw httpError("Patient not found", 404);
    }

    record.patient = { _id: patient._id, name: patient.userId?.name };

    if (has("PROFILE")) {
        Object.assign(record.patient, {
            dateOfBirth: patient.dateOfBirth,
            gender: patient.gender,
            bloodGroup: patient.bloodGroup,
            height: patient.height,
            weight: patient.weight,
            allergies: patient.allergies,
            medicalHistory: patient.medicalHistory,
            emergencyContact: patient.emergencyContact,
        });
    }

    const [reports, prescriptions, appointments] = await Promise.all([
        has("REPORTS")
            ? Report.find({ patientId }).select("-storageKey").sort({ reportDate: -1 })
            : null,
        has("PRESCRIPTIONS")
            ? Prescription.find({ patientId })
                .populate("doctorId", "specialization")
                .sort({ prescriptionDate: -1 })
            : null,
        has("APPOINTMENTS")
            ? Appointment.find({ patientId })
                .populate("doctorId", "specialization")
                .populate("hospitalId", "hospitalName")
                .sort({ appointmentDate: -1 })
            : null,
    ]);

    if (reports) {
        record.reports = reports;
        record.trends = await getTrendsForPatientId(patientId);
    }
    if (prescriptions) record.prescriptions = prescriptions;
    if (appointments) record.appointments = appointments;

    await AccessLog.create({
        patientId,
        actorUserId: doctorUserId,
        actorRole: "DOCTOR",
        doctorId: doctor._id,
        grantId: grant._id,
        scopes: grant.scopes,
        action: "VIEW_RECORD",
        ip: meta.ip,
    });

    return record;
};

// For other modules (e.g. report downloads): is there an active grant
// covering this scope? Logs the access when there is.
const authorizeDoctorAccess = async (
    doctorUserId,
    patientId,
    scope,
    meta = {}
) => {
    const doctor = await Doctor.findOne({ userId: doctorUserId });

    if (!doctor) {
        return null;
    }

    const grant = await AccessGrant.findOne({
        doctorId: doctor._id,
        patientId,
        scopes: scope,
        ...activeGrantFilter(),
    });

    if (grant) {
        await AccessLog.create({
            patientId,
            actorUserId: doctorUserId,
            actorRole: "DOCTOR",
            doctorId: doctor._id,
            grantId: grant._id,
            scopes: [scope],
            action: meta.action || "VIEW",
            ip: meta.ip,
        });
    }

    return grant;
};

module.exports = {
    SCOPES,
    grantAccess,
    shareRecordsForAppointment,
    listGrants,
    revokeGrant,
    getAccessLog,
    listDoctorPatients,
    getPatientRecordForDoctor,
    authorizeDoctorAccess,
};
