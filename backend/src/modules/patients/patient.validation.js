const validatePatientProfile = (data) => {
    const errors = {};

    const allowedGenders = ["MALE", "FEMALE", "OTHER"];

    const allowedBloodGroups = [
        "A+",
        "A-",
        "B+",
        "B-",
        "AB+",
        "AB-",
        "O+",
        "O-",
    ];

    if (data.dateOfBirth) {
        const dateOfBirth = new Date(data.dateOfBirth);

        if (Number.isNaN(dateOfBirth.getTime())) {
            errors.dateOfBirth = "Invalid date of birth";
        } else if (dateOfBirth > new Date()) {
            errors.dateOfBirth = "Date of birth cannot be in the future";
        }
    }

    if (data.gender && !allowedGenders.includes(data.gender)) {
        errors.gender = "Invalid gender";
    }

    if (data.bloodGroup && !allowedBloodGroups.includes(data.bloodGroup)) {
        errors.bloodGroup = "Invalid blood group";
    }

    if (data.height !== undefined) {
        if (
            typeof data.height !== "number" ||
            data.height <= 0
        ) {
            errors.height = "Height must be a positive number";
        }
    }

    if (data.weight !== undefined) {
        if (
            typeof data.weight !== "number" ||
            data.weight <= 0
        ) {
            errors.weight = "Weight must be a positive number";
        }
    }

    if (data.allergies !== undefined) {
        if (!Array.isArray(data.allergies)) {
            errors.allergies = "Allergies must be an array";
        }
    }

    if (data.medicalHistory !== undefined) {
        if (!Array.isArray(data.medicalHistory)) {
            errors.medicalHistory = "Medical history must be an array";
        }
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

module.exports = {
    validatePatientProfile,
};