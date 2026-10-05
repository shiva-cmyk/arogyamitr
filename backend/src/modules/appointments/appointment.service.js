const Appointment = require("./appointment.model");
const Patient = require("../patients/patient.model");
const Doctor = require("../doctors/doctor.model");
const Hospital = require("../hospitals/hospital.model");

const createAppointment = async (
    patientUserId,
    { doctorId, hospitalId, appointmentDate, reason, notes }
) => {
    // Find the patient profile using the authenticated user's ID.
    const patient = await Patient.findOne({
        userId: patientUserId,
    });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    // Verify that the doctor exists.
    const doctor = await Doctor.findById(doctorId);

    if (!doctor) {
        const error = new Error("Doctor not found");
        error.statusCode = 404;
        throw error;
    }

    // Verify that the hospital exists.
    const hospital = await Hospital.findById(hospitalId);

    if (!hospital) {
        const error = new Error("Hospital not found");
        error.statusCode = 404;
        throw error;
    }

    // Prevent double booking for the same doctor at the same time.
    const existingAppointment = await Appointment.findOne({
        doctorId,
        appointmentDate: new Date(appointmentDate),
        status: {
            $in: ["PENDING", "CONFIRMED"],
        },
    });

    if (existingAppointment) {
        const error = new Error(
            "Doctor is already booked for this time"
        );
        error.statusCode = 409;
        throw error;
    }

    const appointment = await Appointment.create({
        patientId: patient._id,
        doctorId,
        hospitalId,
        appointmentDate: new Date(appointmentDate),
        reason: reason.trim(),
        notes: notes?.trim(),
    });

    return appointment;
};

const getPatientAppointments = async (patientUserId) => {
    const patient = await Patient.findOne({
        userId: patientUserId,
    });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const appointments = await Appointment.find({
        patientId: patient._id,
    })
        .populate("doctorId", "userId specialization qualification")
        .populate("hospitalId", "hospitalName hospitalType")
        .sort({ appointmentDate: 1 });

    return appointments;
};

const getDoctorAppointments = async (doctorUserId) => {
    const doctor = await Doctor.findOne({
        userId: doctorUserId,
    });

    if (!doctor) {
        const error = new Error("Doctor profile not found");
        error.statusCode = 404;
        throw error;
    }

    const appointments = await Appointment.find({
        doctorId: doctor._id,
    })
        .populate("patientId", "userId dateOfBirth gender bloodGroup")
        .populate("hospitalId", "hospitalName hospitalType")
        .sort({ appointmentDate: 1 });

    return appointments;
};

const updateAppointmentStatus = async (
    appointmentId,
    userId,
    role,
    { status, cancellationReason, doctorNotes }
) => {
    const appointment = await Appointment.findById(
        appointmentId
    );

    if (!appointment) {
        const error = new Error("Appointment not found");
        error.statusCode = 404;
        throw error;
    }

    // Find the profile associated with the authenticated user.
    let profileId;

    if (role === "PATIENT") {
        const patient = await Patient.findOne({ userId });

        if (!patient) {
            const error = new Error("Patient profile not found");
            error.statusCode = 404;
            throw error;
        }

        profileId = patient._id;

        if (
            appointment.patientId.toString() !==
            profileId.toString()
        ) {
            const error = new Error(
                "You can only update your own appointments"
            );
            error.statusCode = 403;
            throw error;
        }

        // Patients can only cancel their appointment.
        if (status !== "CANCELLED") {
            const error = new Error(
                "Patients can only cancel appointments"
            );
            error.statusCode = 403;
            throw error;
        }
    }

    if (role === "DOCTOR") {
        const doctor = await Doctor.findOne({ userId });

        if (!doctor) {
            const error = new Error("Doctor profile not found");
            error.statusCode = 404;
            throw error;
        }

        profileId = doctor._id;

        if (
            appointment.doctorId.toString() !==
            profileId.toString()
        ) {
            const error = new Error(
                "You can only update appointments assigned to you"
            );
            error.statusCode = 403;
            throw error;
        }
    }

    if (role === "HOSPITAL") {
        const hospital = await Hospital.findOne({ userId });

        if (!hospital) {
            const error = new Error("Hospital profile not found");
            error.statusCode = 404;
            throw error;
        }

        profileId = hospital._id;

        if (
            appointment.hospitalId.toString() !==
            profileId.toString()
        ) {
            const error = new Error(
                "You can only update appointments belonging to your hospital"
            );
            error.statusCode = 403;
            throw error;
        }
    }

    // Prevent modification of completed/cancelled/rejected appointments.
    if (
        ["COMPLETED", "CANCELLED", "REJECTED"].includes(
            appointment.status
        )
    ) {
        const error = new Error(
            `Appointment is already ${appointment.status.toLowerCase()}`
        );
        error.statusCode = 400;
        throw error;
    }

    // Validate status transitions.
    if (
        role === "DOCTOR" &&
        !["CONFIRMED", "COMPLETED", "REJECTED", "CANCELLED"].includes(
            status
        )
    ) {
        const error = new Error("Invalid doctor status update");
        error.statusCode = 400;
        throw error;
    }

    if (
        role === "HOSPITAL" &&
        !["CONFIRMED", "REJECTED", "CANCELLED"].includes(status)
    ) {
        const error = new Error("Invalid hospital status update");
        error.statusCode = 400;
        throw error;
    }

    appointment.status = status;

    if (status === "CANCELLED" || status === "REJECTED") {
        appointment.cancelledBy = role;

        if (cancellationReason) {
            appointment.cancellationReason =
                cancellationReason.trim();
        }
    }

    if (doctorNotes && role === "DOCTOR") {
        appointment.doctorNotes = doctorNotes.trim();
    }

    await appointment.save();

    return appointment;
};

module.exports = {
    createAppointment,
    getPatientAppointments,
    getDoctorAppointments,
    updateAppointmentStatus,
};