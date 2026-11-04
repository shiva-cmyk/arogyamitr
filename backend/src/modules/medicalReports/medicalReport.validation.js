const validateCreateMedicalReport = (data) => {
    const errors = {};

    if (
        !data.reportType ||
        typeof data.reportType !== "string" ||
        data.reportType.trim().length < 2
    ) {
        errors.reportType = "Report type is required";
    }

    if (
        !data.reportName ||
        typeof data.reportName !== "string" ||
        data.reportName.trim().length < 2
    ) {
        errors.reportName = "Report name is required";
    }

    if (
        !data.fileUrl ||
        typeof data.fileUrl !== "string" ||
        data.fileUrl.trim().length < 2
    ) {
        errors.fileUrl = "Report file URL is required";
    }

    if (data.extractedText !== undefined) {
        if (
            typeof data.extractedText !== "string" ||
            data.extractedText.length > 50000
        ) {
            errors.extractedText =
                "Extracted text must be a string with maximum 50000 characters";
        }
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

module.exports = {
    validateCreateMedicalReport,
};