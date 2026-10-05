const Hospital = require("./hospital.model");

const createHospitalProfile = async (userId, data) => {
    const existingHospital = await Hospital.findOne({ userId });

    if (existingHospital) {
        const error = new Error("Hospital profile already exists");
        error.statusCode = 409;
        throw error;
    }

    const existingRegistration = await Hospital.findOne({
        registrationNumber: data.registrationNumber.trim(),
    });

    if (existingRegistration) {
        const error = new Error(
            "A hospital profile with this registration number already exists"
        );
        error.statusCode = 409;
        throw error;
    }

    const hospital = await Hospital.create({
        userId,
        ...data,
        registrationNumber: data.registrationNumber.trim(),
    });

    return hospital;
};

const getHospitalProfile = async (userId) => {
    const hospital = await Hospital.findOne({ userId });

    if (!hospital) {
        const error = new Error("Hospital profile not found");
        error.statusCode = 404;
        throw error;
    }

    return hospital;
};

const updateHospitalProfile = async (userId, data) => {
    if (data.registrationNumber) {
        const existingRegistration = await Hospital.findOne({
            registrationNumber: data.registrationNumber.trim(),
            userId: { $ne: userId },
        });

        if (existingRegistration) {
            const error = new Error(
                "A hospital profile with this registration number already exists"
            );
            error.statusCode = 409;
            throw error;
        }

        data.registrationNumber = data.registrationNumber.trim();
    }

    const hospital = await Hospital.findOneAndUpdate(
        { userId },
        { $set: data },
        {
            new: true,
            runValidators: true,
        }
    );

    if (!hospital) {
        const error = new Error("Hospital profile not found");
        error.statusCode = 404;
        throw error;
    }

    return hospital;
};

module.exports = {
    createHospitalProfile,
    getHospitalProfile,
    updateHospitalProfile,
};