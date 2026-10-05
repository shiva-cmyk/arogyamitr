const Patient = require("./patient.model");

const createPatientProfile = async (userId, data) => {
    const existingPatient = await Patient.findOne({ userId });

    if (existingPatient) {
        const error = new Error("Patient profile already exists");
        error.statusCode = 409;
        throw error;
    }

    const patient = await Patient.create({
        userId,
        ...data,
    });

    return patient;
};

const getPatientProfile = async (userId) => {
    const patient = await Patient.findOne({ userId });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    return patient;
};

const updatePatientProfile = async (userId, data) => {
    const patient = await Patient.findOneAndUpdate(
        { userId },
        { $set: data },
        {
            new: true,
            runValidators: true,
        }
    );

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    return patient;
};

module.exports = {
    createPatientProfile,
    getPatientProfile,
    updatePatientProfile,
};