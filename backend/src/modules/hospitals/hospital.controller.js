const {
    validateHospitalProfile,
} = require("./hospital.validation");

const {
    createHospitalProfile,
    getHospitalProfile,
    updateHospitalProfile,
} = require("./hospital.service");

const createProfile = async (req, res, next) => {
    try {
        const validation = validateHospitalProfile(req.body);

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const hospital = await createHospitalProfile(
            req.user.userId,
            req.body
        );

        return res.status(201).json({
            success: true,
            message: "Hospital profile created successfully",
            data: hospital,
        });
    } catch (error) {
        next(error);
    }
};

const getProfile = async (req, res, next) => {
    try {
        const hospital = await getHospitalProfile(req.user.userId);

        return res.status(200).json({
            success: true,
            message: "Hospital profile fetched successfully",
            data: hospital,
        });
    } catch (error) {
        next(error);
    }
};

const updateProfile = async (req, res, next) => {
    try {
        const validation = validateHospitalProfile(
            req.body,
            true
        );

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const hospital = await updateHospitalProfile(
            req.user.userId,
            req.body
        );

        return res.status(200).json({
            success: true,
            message: "Hospital profile updated successfully",
            data: hospital,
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