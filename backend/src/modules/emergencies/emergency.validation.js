const mongoose = require("mongoose");

const validateCoordinates = (coordinates) => {
    if (!Array.isArray(coordinates) || coordinates.length !== 2) {
        return false;
    }

    const [longitude, latitude] = coordinates;

    return (
        typeof longitude === "number" &&
        typeof latitude === "number" &&
        longitude >= -180 &&
        longitude <= 180 &&
        latitude >= -90 &&
        latitude <= 90
    );
};

const validateCreateEmergency = (data) => {
    const errors = {};

    if (!data.patientLocation) {
        errors.patientLocation = "Patient location is required";
    } else if (!validateCoordinates(data.patientLocation.coordinates)) {
        errors.patientLocation =
            "Location coordinates must be [longitude, latitude]";
    }

    if (data.emergencyType) {
        const allowedTypes = [
            "MEDICAL",
            "ACCIDENT",
            "CARDIAC",
            "BREATHING",
            "UNCONSCIOUS",
            "OTHER",
        ];

        if (!allowedTypes.includes(data.emergencyType)) {
            errors.emergencyType = "Invalid emergency type";
        }
    }

    if (
        data.description !== undefined &&
        typeof data.description !== "string"
    ) {
        errors.description = "Description must be a string";
    }

    return errors;
};

const validateObjectId = (value) => {
    return mongoose.Types.ObjectId.isValid(value);
};

module.exports = {
    validateCoordinates,
    validateCreateEmergency,
    validateObjectId,
};