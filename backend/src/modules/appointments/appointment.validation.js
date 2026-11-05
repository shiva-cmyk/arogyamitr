const validateCreateAppointment = (data) => {
    const errors = {};

    if (!data.doctorId) {
        errors.doctorId = "Doctor ID is required";
    }

    if (!data.hospitalId) {
        errors.hospitalId = "Hospital ID is required";
    }

    if (!data.appointmentDate) {
        errors.appointmentDate =
            "Appointment date and time are required";
    } else {
        const appointmentDate = new Date(data.appointmentDate);

        if (Number.isNaN(appointmentDate.getTime())) {
            errors.appointmentDate =
                "Invalid appointment date and time";
        } else if (appointmentDate <= new Date()) {
            errors.appointmentDate =
                "Appointment must be scheduled for a future date and time";
        }
    }

    if (
        !data.reason ||
        typeof data.reason !== "string" ||
        data.reason.trim().length < 2
    ) {
        errors.reason = "Appointment reason is required";
    }

    if (
        data.mode !== undefined &&
        !["IN_PERSON", "VIDEO"].includes(data.mode)
    ) {
        errors.mode = "Mode must be IN_PERSON or VIDEO";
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

const validateAppointmentStatusUpdate = (data) => {
    const errors = {};

    const allowedStatuses = [
        "CONFIRMED",
        "COMPLETED",
        "CANCELLED",
        "REJECTED",
    ];

    if (!data.status) {
        errors.status = "Status is required";
    } else if (!allowedStatuses.includes(data.status)) {
        errors.status = "Invalid appointment status";
    }

    if (data.cancellationReason !== undefined) {
        if (
            typeof data.cancellationReason !== "string" ||
            data.cancellationReason.length > 500
        ) {
            errors.cancellationReason =
                "Cancellation reason must be a string with maximum 500 characters";
        }
    }

    if (data.doctorNotes !== undefined) {
        if (
            typeof data.doctorNotes !== "string" ||
            data.doctorNotes.length > 1000
        ) {
            errors.doctorNotes =
                "Doctor notes must be a string with maximum 1000 characters";
        }
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

module.exports = {
    validateCreateAppointment,
    validateAppointmentStatusUpdate,
};