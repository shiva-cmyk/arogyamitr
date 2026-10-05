const Doctor = require("./doctor.model");

const createDoctorProfile = async (userId, data) => {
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

    const doctor = await Doctor.create({
        userId,
        ...data,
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

    return doctor;
};

const updateDoctorProfile = async (userId, data) => {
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

    const doctor = await Doctor.findOneAndUpdate(
        { userId },
        { $set: data },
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