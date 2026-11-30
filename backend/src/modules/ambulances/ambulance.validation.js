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

const validateCreateAmbulance = (data) => {
    const errors = {};

    if (!data.vehicleNumber || typeof data.vehicleNumber !== "string") {
        errors.vehicleNumber = "Vehicle number is required";
    }

    if (!data.driverName || typeof data.driverName !== "string") {
        errors.driverName = "Driver name is required";
    }

    if (!data.driverPhone || typeof data.driverPhone !== "string") {
        errors.driverPhone = "Driver phone is required";
    }

    if (
        data.currentLocation &&
        !validateCoordinates(data.currentLocation.coordinates)
    ) {
        errors.currentLocation =
            "Location coordinates must be [longitude, latitude]";
    }

    return errors;
};

const validateObjectId = (value) => {
    return mongoose.Types.ObjectId.isValid(value);
};

module.exports = {
    validateCoordinates,
    validateCreateAmbulance,
    validateObjectId,
};