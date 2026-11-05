const mongoose = require("mongoose");

const Appointment = require("./appointment.model");
const {
    assertIsBookableSlot,
    getAvailableSlots,
} = require("./appointment.slots");
const {
    shareRecordsForAppointment,
} = require("../consents/consent.service");
const {
    appointmentRequested,
    appointmentStatusChanged,
} = require("../notifications/notification.triggers");
const Patient = require("../patients/patient.model");
const Doctor = require("../doctors/doctor.model");
const Hospital = require("../hospitals/hospital.model");

const createAppointment = async (
    patientUserId,
    {
        doctorId,
        hospitalId,
        appointmentDate,
        reason,
        notes,
        shareRecords,
        mode = "IN_PERSON",
    }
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
    if (doctor.hospitalId.toString() !== hospital._id.toString()) {
        const error = new Error(
            "Doctor does not belong to the selected hospital"
        );
        error.statusCode = 400;
        throw error;
    }

    // Patients may only book credentialed doctors at verified hospitals.
    if (!doctor.isVerified || !hospital.isVerified) {
        const error = new Error(
            "This doctor is not yet verified and cannot accept bookings"
        );
        error.statusCode = 400;
        throw error;
    }

    if (mode === "VIDEO" && !doctor.offersVideo) {
        const error = new Error("This doctor does not offer video consultations");
        error.statusCode = 400;
        error.details = { mode: "This doctor only sees patients in person" };
        throw error;
    }

    const startAt = new Date(appointmentDate);

    // Only the doctor's published slots can be booked.
    assertIsBookableSlot(doctor, startAt);

    // Fast, friendly check for appointments made before slot holding
    // existed; the unique index below is what actually prevents races.
    const existingAppointment = await Appointment.findOne({
        doctorId,
        appointmentDate: startAt,
        status: {
            $in: ["PENDING", "CONFIRMED"],
        },
    });

    if (existingAppointment) {
        throw slotTakenError();
    }

    let appointment;

    try {
        appointment = await Appointment.create({
            patientId: patient._id,
            doctorId,
            hospitalId,
            appointmentDate: startAt,
            reason: reason.trim(),
            notes: notes?.trim(),
            mode,
            durationMinutes: doctor.slotDurationMinutes || 15,
        });
    } catch (error) {
        if (error.code === 11000) {
            throw slotTakenError();
        }

        throw error;
    }

    // Explicit opt-in only: the patient ticked "share my records".
    if (shareRecords === true) {
        await shareRecordsForAppointment(appointment);
    }

    await appointmentRequested(appointment);

    return appointment;
};

const slotTakenError = () => {
    const error = new Error(
        "This slot was just booked by someone else. Please pick another time."
    );
    error.statusCode = 409;
    return error;
};

// Public: free slots for a verified doctor on a date (YYYY-MM-DD).
const getDoctorAvailability = async (doctorId, date) => {
    if (!mongoose.Types.ObjectId.isValid(doctorId)) {
        const error = new Error("Invalid doctorId");
        error.statusCode = 400;
        throw error;
    }

    const doctor = await Doctor.findOne({ _id: doctorId, isVerified: true });

    if (!doctor) {
        const error = new Error("Doctor not found");
        error.statusCode = 404;
        throw error;
    }

    const slots = await getAvailableSlots(doctor, date);

    return {
        doctorId: doctor._id,
        date,
        timeZone: doctor.timeZone,
        slotDurationMinutes: doctor.slotDurationMinutes,
        slots,
    };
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
        .populate({
            path: "doctorId",
            select: "userId specialization qualification",
            populate: { path: "userId", select: "name" },
        })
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
        .populate({
            path: "patientId",
            select: "userId dateOfBirth gender bloodGroup",
            populate: { path: "userId", select: "name" },
        })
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

    const allowedTransitions = {
        PENDING: {
            PATIENT: ["CANCELLED"],
            DOCTOR: ["CONFIRMED", "REJECTED", "CANCELLED"],
            HOSPITAL: ["CONFIRMED", "REJECTED", "CANCELLED"],
        },

        CONFIRMED: {
            PATIENT: ["CANCELLED"],
            DOCTOR: ["COMPLETED", "CANCELLED"],
            HOSPITAL: ["CANCELLED"],
        },

        COMPLETED: {
            PATIENT: [],
            DOCTOR: [],
            HOSPITAL: [],
        },

        CANCELLED: {
            PATIENT: [],
            DOCTOR: [],
            HOSPITAL: [],
        },

        REJECTED: {
            PATIENT: [],
            DOCTOR: [],
            HOSPITAL: [],
        },
    };
    const roleTransitions =
        allowedTransitions[appointment.status]?.[role] || [];

    if (!roleTransitions.includes(status)) {
        const error = new Error(
            `Cannot change appointment from ${appointment.status} to ${status}`
        );
        error.statusCode = 400;
        throw error;
    }

    const changes = { status };

    if (status === "CANCELLED") {
        changes.cancelledBy = role;
    }

    // The reason is kept for rejections too, so the patient learns why.
    if (["CANCELLED", "REJECTED"].includes(status) && cancellationReason) {
        changes.cancellationReason = cancellationReason.trim();
    }

    // A cancelled or rejected appointment frees its slot for others.
    if (["CANCELLED", "REJECTED"].includes(status)) {
        changes.isSlotHeld = false;
    }

    if (status === "COMPLETED") {
        changes.completedAt = new Date();
    }

    if (doctorNotes && role === "DOCTOR") {
        changes.doctorNotes = doctorNotes.trim();
    }

    // Guarded on the status we validated against, so two simultaneous
    // updates (e.g. patient cancels while doctor confirms) can't both apply.
    const updated = await Appointment.findOneAndUpdate(
        { _id: appointment._id, status: appointment.status },
        { $set: changes },
        { returnDocument: "after", runValidators: true }
    );

    if (!updated) {
        const error = new Error(
            "Appointment was changed by someone else. Please refresh."
        );
        error.statusCode = 409;
        throw error;
    }

    await appointmentStatusChanged(updated, role);

    return updated;
};

// Hospital front desk: every appointment at this hospital.
const getHospitalAppointments = async (hospitalUserId) => {
    const hospital = await Hospital.findOne({ userId: hospitalUserId });

    if (!hospital) {
        const error = new Error("Hospital profile not found");
        error.statusCode = 404;
        throw error;
    }

    return Appointment.find({ hospitalId: hospital._id })
        .populate({
            path: "patientId",
            select: "userId gender",
            populate: { path: "userId", select: "name" },
        })
        .populate({
            path: "doctorId",
            select: "userId specialization",
            populate: { path: "userId", select: "name" },
        })
        .sort({ appointmentDate: 1 });
};

module.exports = {
    getHospitalAppointments,
    createAppointment,
    getPatientAppointments,
    getDoctorAppointments,
    getDoctorAvailability,
    updateAppointmentStatus,
};