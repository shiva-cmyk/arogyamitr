const {
    validateDoctorProfile,
} = require("./doctor.validation");

const {
    createDoctorProfile,
    getDoctorProfile,
    updateDoctorProfile,
} = require("./doctor.service");

const createProfile = async (req, res, next) => {
    try {
        const validation = validateDoctorProfile(req.body, true);
        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const doctor = await createDoctorProfile(
            req.user.userId,
            req.body
        );

        return res.status(201).json({
            success: true,
            message: "Doctor profile created successfully",
            data: doctor,
        });
    } catch (error) {
        next(error);
    }
};

const getProfile = async (req, res, next) => {
    try {
        const doctor = await getDoctorProfile(req.user.userId);

        return res.status(200).json({
            success: true,
            message: "Doctor profile fetched successfully",
            data: doctor,
        });
    } catch (error) {
        next(error);
    }
};

const updateProfile = async (req, res, next) => {
    try {
        const validation = validateDoctorProfile(req.body, true);

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const doctor = await updateDoctorProfile(
            req.user.userId,
            req.body
        );

        return res.status(200).json({
            success: true,
            message: "Doctor profile updated successfully",
            data: doctor,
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