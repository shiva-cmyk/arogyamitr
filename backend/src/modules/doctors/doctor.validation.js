const validateDoctorProfile = (data, isUpdate = false) => {
    const errors = {};

    if (!isUpdate || data.specialization !== undefined) {
        if (
            !data.specialization ||
            typeof data.specialization !== "string" ||
            data.specialization.trim().length < 2
        ) {
            errors.specialization = "Specialization is required";
        }
    }

    if (!isUpdate || data.qualification !== undefined) {
        if (
            !data.qualification ||
            typeof data.qualification !== "string" ||
            data.qualification.trim().length < 2
        ) {
            errors.qualification = "Qualification is required";
        }
    }

    if (data.experience !== undefined) {
        if (
            typeof data.experience !== "number" ||
            data.experience < 0
        ) {
            errors.experience =
                "Experience must be a non-negative number";
        }
    }

    if (!isUpdate || data.licenseNumber !== undefined) {
        if (
            !data.licenseNumber ||
            typeof data.licenseNumber !== "string" ||
            data.licenseNumber.trim().length < 2
        ) {
            errors.licenseNumber = "License number is required";
        }
    }

    if (data.consultationFee !== undefined) {
        if (
            typeof data.consultationFee !== "number" ||
            data.consultationFee < 0
        ) {
            errors.consultationFee =
                "Consultation fee must be a non-negative number";
        }
    }

    if (data.bio !== undefined) {
        if (
            typeof data.bio !== "string" ||
            data.bio.length > 1000
        ) {
            errors.bio =
                "Bio must be a string with maximum 1000 characters";
        }
    }

    if (data.consultationTimings !== undefined) {
        if (!Array.isArray(data.consultationTimings)) {
            errors.consultationTimings =
                "Consultation timings must be an array";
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

            data.consultationTimings.forEach((timing, index) => {
                if (!allowedDays.includes(timing.day)) {
                    errors[`consultationTimings.${index}.day`] =
                        "Invalid day";
                }

                if (!timing.startTime || !timing.endTime) {
                    errors[`consultationTimings.${index}.time`] =
                        "Start time and end time are required";
                }
            });
        }
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

module.exports = {
    validateDoctorProfile,
};