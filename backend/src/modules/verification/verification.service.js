const mongoose = require("mongoose");

const Doctor = require("../doctors/doctor.model");
const Hospital = require("../hospitals/hospital.model");
const { verificationDecided } = require("../notifications/notification.triggers");

const STATUSES = ["PENDING", "VERIFIED", "REJECTED"];

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const validateDecision = ({ approved, note } = {}) => {
    const errors = {};

    if (typeof approved !== "boolean") {
        errors.approved = "approved must be true or false";
    }

    if (note !== undefined && (typeof note !== "string" || note.length > 500)) {
        errors.note = "Note must be a string of at most 500 characters";
    }

    if (approved === false && (!note || !note.trim())) {
        errors.note = "A reason is required when rejecting";
    }

    if (Object.keys(errors).length > 0) {
        const error = httpError("Validation failed", 400);
        error.details = errors;
        throw error;
    }
};

const decisionFields = (actorUserId, { approved, note }) => ({
    isVerified: approved,
    verificationStatus: approved ? "VERIFIED" : "REJECTED",
    verifiedAt: approved ? new Date() : null,
    verifiedBy: actorUserId,
    verificationNote: note?.trim(),
});

const statusFilter = (status) => {
    if (status === undefined) {
        return {};
    }

    if (!STATUSES.includes(status)) {
        throw httpError(`status must be one of ${STATUSES.join(", ")}`, 400);
    }

    return { verificationStatus: status };
};

const assertObjectId = (id, name) => {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw httpError(`Invalid ${name}. Expected MongoDB ObjectId.`, 400);
    }
};

// ---------- Admin ----------

const listHospitals = ({ status } = {}) =>
    Hospital.find(statusFilter(status))
        .populate("userId", "name email phone")
        .sort({ createdAt: 1 });

const listDoctors = ({ status } = {}) =>
    Doctor.find(statusFilter(status))
        .populate("userId", "name email phone")
        .populate("hospitalId", "hospitalName isVerified")
        .sort({ createdAt: 1 });

const setHospitalVerification = async (adminUserId, hospitalId, decision) => {
    assertObjectId(hospitalId, "hospitalId");
    validateDecision(decision);

    const hospital = await Hospital.findByIdAndUpdate(
        hospitalId,
        { $set: decisionFields(adminUserId, decision) },
        { returnDocument: "after" }
    );

    if (!hospital) {
        throw httpError("Hospital not found", 404);
    }

    await verificationDecided(hospital, "HOSPITAL");

    return hospital;
};

// ---------- Doctor verification (hospital or admin) ----------

const getVerifiedHospitalOrThrow = async (userId) => {
    const hospital = await Hospital.findOne({ userId });

    if (!hospital) {
        throw httpError("Hospital profile not found", 404);
    }

    if (!hospital.isVerified) {
        throw httpError(
            "Your hospital must be verified before it can verify doctors",
            403
        );
    }

    return hospital;
};

const listHospitalDoctors = async (hospitalUserId, { status } = {}) => {
    const hospital = await Hospital.findOne({ userId: hospitalUserId });

    if (!hospital) {
        throw httpError("Hospital profile not found", 404);
    }

    return Doctor.find({ hospitalId: hospital._id, ...statusFilter(status) })
        .populate("userId", "name email phone")
        .sort({ createdAt: 1 });
};

// A hospital may only decide on doctors who list it as their hospital.
const setDoctorVerification = async (actor, doctorId, decision) => {
    assertObjectId(doctorId, "doctorId");
    validateDecision(decision);

    const filter = { _id: doctorId };

    if (actor.role === "HOSPITAL") {
        const hospital = await getVerifiedHospitalOrThrow(actor.userId);
        filter.hospitalId = hospital._id;
    }

    const doctor = await Doctor.findOneAndUpdate(
        filter,
        { $set: decisionFields(actor.userId, decision) },
        { returnDocument: "after" }
    );

    if (!doctor) {
        throw httpError(
            actor.role === "HOSPITAL"
                ? "Doctor not found at your hospital"
                : "Doctor not found",
            404
        );
    }

    await verificationDecided(doctor, "DOCTOR");

    return doctor;
};

module.exports = {
    listHospitals,
    listDoctors,
    setHospitalVerification,
    listHospitalDoctors,
    setDoctorVerification,
};
