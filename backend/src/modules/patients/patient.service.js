const Patient = require("./patient.model");
const { pickFields } = require("../../utils/pickFields");

// Fields a patient may set on their own profile.
const EDITABLE_FIELDS = [
    "dateOfBirth",
    "gender",
    "bloodGroup",
    "height",
    "weight",
    "address",
    "emergencyContact",
    "allergies",
    "medicalHistory",
];

const createPatientProfile = async (userId, data) => {
    const existingPatient = await Patient.findOne({ userId });

    if (existingPatient) {
        const error = new Error("Patient profile already exists");
        error.statusCode = 409;
        throw error;
    }

    const patient = await Patient.create({
        ...pickFields(data, EDITABLE_FIELDS),
        userId,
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
        { $set: pickFields(data, EDITABLE_FIELDS) },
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