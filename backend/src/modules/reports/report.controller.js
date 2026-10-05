const {
    validateCreateReport,
} = require("./report.validation");

const {
    createReport,
    getPatientReports,
    getReportById,
    deleteReport,
} = require("./report.service");

const create = async (req, res, next) => {
    try {
        const validation = validateCreateReport(req.body);

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const report = await createReport(
            req.user.userId,
            req.body
        );

        return res.status(201).json({
            success: true,
            message: "Medical report created successfully",
            data: report,
        });
    } catch (error) {
        next(error);
    }
};

const getMyReports = async (req, res, next) => {
    try {
        const reports = await getPatientReports(
            req.user.userId
        );

        return res.status(200).json({
            success: true,
            message: "Patient reports fetched successfully",
            data: reports,
        });
    } catch (error) {
        next(error);
    }
};

const getById = async (req, res, next) => {
    try {
        const report = await getReportById(
            req.params.id,
            req.user.userId
        );

        return res.status(200).json({
            success: true,
            message: "Medical report fetched successfully",
            data: report,
        });
    } catch (error) {
        next(error);
    }
};

const remove = async (req, res, next) => {
    try {
        await deleteReport(
            req.params.id,
            req.user.userId
        );

        return res.status(200).json({
            success: true,
            message: "Medical report deleted successfully",
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    create,
    getMyReports,
    getById,
    remove,
};