// Uploaded reports get their file details from the server, so they don't
// need a client-supplied fileUrl.
const validateCreateReport = (data, { requireFileUrl = true } = {}) => {
    const errors = {};

    const allowedReportTypes = [
        "BLOOD_TEST",
        "URINE_TEST",
        "X_RAY",
        "MRI",
        "CT_SCAN",
        "ULTRASOUND",
        "ECG",
        "PRESCRIPTION",
        "DISCHARGE_SUMMARY",
        "OTHER",
    ];

    if (!data.reportType) {
        errors.reportType = "Report type is required";
    } else if (!allowedReportTypes.includes(data.reportType)) {
        errors.reportType = "Invalid report type";
    }

    if (
        !data.title ||
        typeof data.title !== "string" ||
        data.title.trim().length < 2
    ) {
        errors.title = "Report title is required";
    }

    if (!data.reportDate) {
        errors.reportDate = "Report date is required";
    } else {
        const reportDate = new Date(data.reportDate);

        if (Number.isNaN(reportDate.getTime())) {
            errors.reportDate = "Invalid report date";
        }
    }

    if (
        requireFileUrl &&
        (!data.fileUrl ||
            typeof data.fileUrl !== "string" ||
            data.fileUrl.trim().length === 0)
    ) {
        errors.fileUrl = "File URL is required";
    }

    if (data.description !== undefined) {
        if (
            typeof data.description !== "string" ||
            data.description.length > 1000
        ) {
            errors.description =
                "Description must be a string with maximum 1000 characters";
        }
    }

    if (data.fileName !== undefined) {
        if (
            typeof data.fileName !== "string" ||
            data.fileName.length > 255
        ) {
            errors.fileName =
                "File name must be a string with maximum 255 characters";
        }
    }

    if (data.fileType !== undefined) {
        if (
            typeof data.fileType !== "string" ||
            data.fileType.length > 100
        ) {
            errors.fileType =
                "File type must be a string with maximum 100 characters";
        }
    }

    if (data.fileSize !== undefined) {
        if (
            typeof data.fileSize !== "number" ||
            data.fileSize < 0
        ) {
            errors.fileSize = "File size must be a non-negative number";
        }
    }

    if (data.notes !== undefined) {
        if (
            typeof data.notes !== "string" ||
            data.notes.length > 1000
        ) {
            errors.notes =
                "Notes must be a string with maximum 1000 characters";
        }
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

module.exports = {
    validateCreateReport,
};