const {
    validateCreateMedicalReport,
} = require("./medicalReport.validation");

const {
    createMedicalReport,
    getPatientMedicalReports,
    getMedicalReportById,
} = require("./medicalReport.service");

// Create medical report
const create = async (req, res, next) => {
    try {
        const validation =
            validateCreateMedicalReport(req.body);

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const medicalReport =
            await createMedicalReport(
                req.user.userId,
                req.body
            );

        return res.status(201).json({
            success: true,
            message:
                "Medical report created successfully",
            data: medicalReport,
        });
    } catch (error) {
        next(error);
    }
};

// Get all reports for logged-in patient
const getMyReports = async (req, res, next) => {
    try {
        const reports =
            await getPatientMedicalReports(
                req.user.userId
            );

        return res.status(200).json({
            success: true,
            message:
                "Medical reports fetched successfully",
            data: reports,
        });
    } catch (error) {
        next(error);
    }
};

// Get one report
const getById = async (req, res, next) => {
    try {
        const report =
            await getMedicalReportById(
                req.params.id,
                req.user.userId
            );

        return res.status(200).json({
            success: true,
            message:
                "Medical report fetched successfully",
            data: report,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    create,
    getMyReports,
    getById,
};