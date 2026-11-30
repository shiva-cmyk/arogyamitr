const {
    validateCreateAppointment,
    validateAppointmentStatusUpdate,
} = require("./appointment.validation");

const {
    createAppointment,
    getPatientAppointments,
    getDoctorAppointments,
    updateAppointmentStatus,
} = require("./appointment.service");

const create = async (req, res, next) => {
    try {
        const validation = validateCreateAppointment(req.body);

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const appointment = await createAppointment(
            req.user.userId,
            req.body
        );

        return res.status(201).json({
            success: true,
            message: "Appointment created successfully",
            data: appointment,
        });
    } catch (error) {
        next(error);
    }
};

const getMyAppointments = async (req, res, next) => {
    try {
        const appointments = await getPatientAppointments(
            req.user.userId
        );

        return res.status(200).json({
            success: true,
            message: "Patient appointments fetched successfully",
            data: appointments,
        });
    } catch (error) {
        next(error);
    }
};

const getDoctorAppointmentsList = async (
    req,
    res,
    next
) => {
    try {
        const appointments = await getDoctorAppointments(
            req.user.userId
        );

        return res.status(200).json({
            success: true,
            message: "Doctor appointments fetched successfully",
            data: appointments,
        });
    } catch (error) {
        next(error);
    }
};

const updateStatus = async (req, res, next) => {
    try {
        const validation = validateAppointmentStatusUpdate(
            req.body
        );

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        const appointment = await updateAppointmentStatus(
            req.params.id,
            req.user.userId,
            req.user.role,
            req.body
        );

        return res.status(200).json({
            success: true,
            message: "Appointment status updated successfully",
            data: appointment,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    create,
    getMyAppointments,
    getDoctorAppointmentsList,
    updateStatus,
};