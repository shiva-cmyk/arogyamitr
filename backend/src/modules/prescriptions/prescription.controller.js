const {
    validateCreatePrescription,
    validatePrescriptionStatusUpdate,
} = require("./prescription.validation");

const {
    createPrescription,
    getPatientPrescriptions,
    getPrescriptionById,
    updatePrescriptionStatus,
} = require("./prescription.service");

const create = async (req, res, next) => {
    try {
        const validation = validateCreatePrescription(
            req.body
        );

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const prescription = await createPrescription(
            req.user.userId,
            req.body
        );

        return res.status(201).json({
            success: true,
            message: "Prescription created successfully",
            data: prescription,
        });
    } catch (error) {
        next(error);
    }
};

const getMyPrescriptions = async (req, res, next) => {
    try {
        const prescriptions =
            await getPatientPrescriptions(
                req.user.userId
            );

        return res.status(200).json({
            success: true,
            message:
                "Patient prescriptions fetched successfully",
            data: prescriptions,
        });
    } catch (error) {
        next(error);
    }
};

const getById = async (req, res, next) => {
    try {
        const prescription =
            await getPrescriptionById(
                req.params.id,
                req.user.userId
            );

        return res.status(200).json({
            success: true,
            message: "Prescription fetched successfully",
            data: prescription,
        });
    } catch (error) {
        next(error);
    }
};

const updateStatus = async (req, res, next) => {
    try {
        const validation =
            validatePrescriptionStatusUpdate(
                req.body
            );

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const prescription =
            await updatePrescriptionStatus(
                req.params.id,
                req.user.userId,
                req.body.status
            );

        return res.status(200).json({
            success: true,
            message:
                "Prescription status updated successfully",
            data: prescription,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    create,
    getMyPrescriptions,
    getById,
    updateStatus,
};