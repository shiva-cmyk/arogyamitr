const {
    validatePatientProfile,
} = require("./patient.validation");

const {
    createPatientProfile,
    getPatientProfile,
    updatePatientProfile,
} = require("./patient.service");

const createProfile = async (req, res, next) => {
    try {
        const validation = validatePatientProfile(req.body);

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const patient = await createPatientProfile(
            req.user.userId,
            req.body
        );

        return res.status(201).json({
            success: true,
            message: "Patient profile created successfully",
            data: patient,
        });
    } catch (error) {
        next(error);
    }
};

const getProfile = async (req, res, next) => {
    try {
        const patient = await getPatientProfile(req.user.userId);

        return res.status(200).json({
            success: true,
            message: "Patient profile fetched successfully",
            data: patient,
        });
    } catch (error) {
        next(error);
    }
};

const updateProfile = async (req, res, next) => {
    try {
        const validation = validatePatientProfile(req.body);

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const patient = await updatePatientProfile(
            req.user.userId,
            req.body
        );

        return res.status(200).json({
            success: true,
            message: "Patient profile updated successfully",
            data: patient,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    createProfile,
    getProfile,
    updateProfile,
};