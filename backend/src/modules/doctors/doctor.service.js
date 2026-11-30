const mongoose = require("mongoose");

const Doctor = require("./doctor.model");
const Hospital = require("../hospitals/hospital.model");
const { pickFields } = require("../../utils/pickFields");
const { normalizeHprId } = require("../../utils/abdmIdentifiers");

// Fields a doctor may set on their own profile. Verification status is
// server-owned and can never come from the request body.
const EDITABLE_FIELDS = [
    "hospitalId",
    "specialization",
    "qualification",
    "experience",
    "licenseNumber",
    "consultationFee",
    "bio",
    "clinic",
    "consultationTimings",
    "slotDurationMinutes",
    "timeZone",
    "hprId",
    "offersVideo",
];

// Stores the HPR id in its canonical form; "" or null clears it. The
// controller has already rejected malformed values.
const normalizeRegistryId = (data) => {
    if (data.hprId !== undefined) {
        data.hprId = data.hprId ? normalizeHprId(data.hprId) : null;
    }

    return data;
};

const UNVERIFIED_STATE = {
    isVerified: false,
    verificationStatus: "PENDING",
    verifiedAt: null,
    verifiedBy: null,
    verificationNote: "Re-verification required after profile change",
};

const assertHospitalExists = async (hospitalId) => {
    const hospital = mongoose.Types.ObjectId.isValid(hospitalId)
        ? await Hospital.exists({ _id: hospitalId })
        : null;

    if (!hospital) {
        const error = new Error("Hospital not found");
        error.statusCode = 400;
        throw error;
    }
};

const createDoctorProfile = async (userId, input) => {
    const data = normalizeRegistryId(pickFields(input, EDITABLE_FIELDS));

    const existingDoctor = await Doctor.findOne({ userId });

    if (existingDoctor) {
        const error = new Error("Doctor profile already exists");
        error.statusCode = 409;
        throw error;
    }

    const existingLicense = await Doctor.findOne({
        licenseNumber: data.licenseNumber.trim(),
    });

    if (existingLicense) {
        const error = new Error(
            "A doctor profile with this license number already exists"
        );
        error.statusCode = 409;
        throw error;
    }

    await assertHospitalExists(data.hospitalId);

    const doctor = await Doctor.create({
        ...data,
        userId,
        licenseNumber: data.licenseNumber.trim(),
    });

    return doctor;
};

const getDoctorProfile = async (userId) => {
    const doctor = await Doctor.findOne({ userId });

    if (!doctor) {
        const error = new Error("Doctor profile not found");
        error.statusCode = 404;
        throw error;
    }

    // hospitalId stays an id; the name is added alongside for display
    // (the public directory hides unverified hospitals).
    const hospital = await Hospital.findById(doctor.hospitalId)
        .select("hospitalName isVerified address")
        .lean();

    return { ...doctor.toJSON(), hospital };
};

const updateDoctorProfile = async (userId, input) => {
    const data = normalizeRegistryId(pickFields(input, EDITABLE_FIELDS));

    if (data.hospitalId !== undefined) {
        await assertHospitalExists(data.hospitalId);
    }

    if (data.licenseNumber) {
        const existingLicense = await Doctor.findOne({
            licenseNumber: data.licenseNumber.trim(),
            userId: { $ne: userId },
        });

        if (existingLicense) {
            const error = new Error(
                "A doctor profile with this license number already exists"
            );
            error.statusCode = 409;
            throw error;
        }

        data.licenseNumber = data.licenseNumber.trim();
    }

    const current = await Doctor.findOne({ userId });

    if (!current) {
        const error = new Error("Doctor profile not found");
        error.statusCode = 404;
        throw error;
    }

    // A new licence or a move to another hospital must be re-verified.
    const licenseChanged =
        data.licenseNumber !== undefined &&
        data.licenseNumber !== current.licenseNumber;
    const hospitalChanged =
        data.hospitalId !== undefined &&
        String(data.hospitalId) !== String(current.hospitalId);

    const update = { ...data };

    if (licenseChanged || hospitalChanged) {
        Object.assign(update, UNVERIFIED_STATE);
    }

    const doctor = await Doctor.findOneAndUpdate(
        { userId },
        { $set: update },
        {
            new: true,
            runValidators: true,
        }
    );

    if (!doctor) {
        const error = new Error("Doctor profile not found");
        error.statusCode = 404;
        throw error;
    }

    return doctor;
};

module.exports = {
    createDoctorProfile,
    getDoctorProfile,
    updateDoctorProfile,
};