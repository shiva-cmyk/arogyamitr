const { normalizeHfrId } = require("../../utils/abdmIdentifiers");

const validateHospitalProfile = (data, isUpdate = false) => {
    const errors = {};

    if (!isUpdate || data.hospitalName !== undefined) {
        if (
            !data.hospitalName ||
            typeof data.hospitalName !== "string" ||
            data.hospitalName.trim().length < 2
        ) {
            errors.hospitalName = "Hospital name is required";
        }
    }

    if (!isUpdate || data.registrationNumber !== undefined) {
        if (
            !data.registrationNumber ||
            typeof data.registrationNumber !== "string" ||
            data.registrationNumber.trim().length < 2
        ) {
            errors.registrationNumber =
                "Registration number is required";
        }
    }

    const allowedHospitalTypes = [
        "GOVERNMENT",
        "PRIVATE",
        "MULTISPECIALTY",
        "SPECIALTY",
        "CLINIC",
    ];

    if (data.hospitalType !== undefined) {
        if (!allowedHospitalTypes.includes(data.hospitalType)) {
            errors.hospitalType = "Invalid hospital type";
        }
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

    if (data.phone !== undefined) {
        if (typeof data.phone !== "string") {
            errors.phone = "Phone must be a string";
        }
    }

    if (data.email !== undefined) {
        if (typeof data.email !== "string") {
            errors.email = "Email must be a string";
        } else {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

            if (!emailRegex.test(data.email.trim())) {
                errors.email = "Enter a valid email address";
            }
        }
    }

    if (data.website !== undefined) {
        if (typeof data.website !== "string") {
            errors.website = "Website must be a string";
        }
    }

    if (data.specializations !== undefined) {
        if (!Array.isArray(data.specializations)) {
            errors.specializations =
                "Specializations must be an array";
        }
    }

    if (data.facilities !== undefined) {
        if (!Array.isArray(data.facilities)) {
            errors.facilities = "Facilities must be an array";
        }
    }

    if (data.emergencyAvailable !== undefined) {
        if (typeof data.emergencyAvailable !== "boolean") {
            errors.emergencyAvailable =
                "Emergency availability must be a boolean";
        }
    }

    // Emergency routing finds hospitals by location, so an emergency-enabled
    // hospital without coordinates would never receive an SOS.
    if (data.location !== undefined) {
        const coordinates = data.location?.coordinates;

        if (
            !Array.isArray(coordinates) ||
            coordinates.length !== 2 ||
            typeof coordinates[0] !== "number" ||
            typeof coordinates[1] !== "number" ||
            coordinates[0] < -180 ||
            coordinates[0] > 180 ||
            coordinates[1] < -90 ||
            coordinates[1] > 90
        ) {
            errors.location =
                "Location coordinates must be [longitude, latitude]";
        }
    } else if (!isUpdate && data.emergencyAvailable === true) {
        errors.location =
            "Location is required for emergency-enabled hospitals";
    }

    if (data.operatingHours !== undefined) {
        if (!Array.isArray(data.operatingHours)) {
            errors.operatingHours =
                "Operating hours must be an array";
        } else {
            const allowedDays = [
                "MONDAY",
                "TUESDAY",
                "WEDNESDAY",
                "THURSDAY",
                "FRIDAY",
                "SATURDAY",
                "SUNDAY",
            ];

            data.operatingHours.forEach((hours, index) => {
                if (!allowedDays.includes(hours.day)) {
                    errors[`operatingHours.${index}.day`] =
                        "Invalid day";
                }

                if (!hours.openTime || !hours.closeTime) {
                    errors[`operatingHours.${index}.time`] =
                        "Open time and close time are required";
                }
            });
        }
    }

    // Optional ABDM Health Facility Registry id; "" or null clears it.
    if (
        data.hfrId !== undefined &&
        data.hfrId !== null &&
        data.hfrId !== "" &&
        !normalizeHfrId(data.hfrId)
    ) {
        errors.hfrId = "HFR ID must be IN followed by 10 digits, e.g. IN2910000123";
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

const MAX_BEDS = 100000;

// PUT /hospitals/capacity: every field optional, at least one required.
// Bed counts are whole numbers, or null for "not reported".
const validateEmergencyCapacity = (data = {}) => {
    const errors = {};
    const fields = ["erBedsAvailable", "icuBedsAvailable", "acceptingEmergencies"];

    if (!fields.some((field) => data[field] !== undefined)) {
        errors.capacity = "Provide erBedsAvailable, icuBedsAvailable or acceptingEmergencies";
    }

    for (const field of ["erBedsAvailable", "icuBedsAvailable"]) {
        const value = data[field];

        if (
            value !== undefined &&
            value !== null &&
            !(Number.isInteger(value) && value >= 0 && value <= MAX_BEDS)
        ) {
            errors[field] = "Must be a whole number of beds (0 or more)";
        }
    }

    if (
        data.acceptingEmergencies !== undefined &&
        typeof data.acceptingEmergencies !== "boolean"
    ) {
        errors.acceptingEmergencies = "Must be true or false";
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

module.exports = {
    validateHospitalProfile,
    validateEmergencyCapacity,
};
