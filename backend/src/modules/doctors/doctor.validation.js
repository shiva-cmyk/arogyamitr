const { normalizeHprId } = require("../../utils/abdmIdentifiers");

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const isValidTimeZone = (timeZone) => {
    if (typeof timeZone !== "string") {
        return false;
    }

    try {
        new Intl.DateTimeFormat("en-US", { timeZone });
        return true;
    } catch {
        return false;
    }
};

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
                } else if (
                    !TIME_PATTERN.test(timing.startTime) ||
                    !TIME_PATTERN.test(timing.endTime)
                ) {
                    errors[`consultationTimings.${index}.time`] =
                        "Times must be in 24-hour HH:MM format";
                } else if (timing.startTime >= timing.endTime) {
                    errors[`consultationTimings.${index}.time`] =
                        "Start time must be before end time";
                }
            });
        }
    }

    if (data.slotDurationMinutes !== undefined) {
        if (
            !Number.isInteger(data.slotDurationMinutes) ||
            data.slotDurationMinutes < 5 ||
            data.slotDurationMinutes > 240
        ) {
            errors.slotDurationMinutes =
                "Slot duration must be a whole number of minutes between 5 and 240";
        }
    }

    // Optional ABDM Healthcare Professionals Registry id; "" or null clears it.
    if (
        data.hprId !== undefined &&
        data.hprId !== null &&
        data.hprId !== "" &&
        !normalizeHprId(data.hprId)
    ) {
        errors.hprId = "HPR ID must be 14 digits, e.g. 71-1234-5678-9012";
    }

    if (data.offersVideo !== undefined && typeof data.offersVideo !== "boolean") {
        errors.offersVideo = "offersVideo must be true or false";
    }

    if (data.timeZone !== undefined && !isValidTimeZone(data.timeZone)) {
        errors.timeZone = "Invalid IANA time zone, e.g. Asia/Kolkata";
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

module.exports = {
    validateDoctorProfile,
};