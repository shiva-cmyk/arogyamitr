// Who may take part in a video consultation, and when.
const mongoose = require("mongoose");

const Appointment = require("../appointments/appointment.model");
const Patient = require("../patients/patient.model");
const Doctor = require("../doctors/doctor.model");

// The room opens 15 minutes before the slot and closes 60 minutes after
// the slot ends, so a late-running clinic can still finish the call.
const OPENS_BEFORE_MS = 15 * 60 * 1000;
const CLOSES_AFTER_MS = 60 * 60 * 1000;
const DEFAULT_DURATION_MINUTES = 15;

const consultError = (message, statusCode, code) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    error.code = code;
    return error;
};

const roomFor = (appointmentId) => `consult:${appointmentId}`;

const consultWindow = (appointment) => {
    const start = new Date(appointment.appointmentDate).getTime();
    const minutes = appointment.durationMinutes || DEFAULT_DURATION_MINUTES;

    return {
        startsAt: new Date(start),
        endsAt: new Date(start + minutes * 60000),
        opensAt: new Date(start - OPENS_BEFORE_MS),
        closesAt: new Date(start + minutes * 60000 + CLOSES_AFTER_MS),
    };
};

// Resolves the signed-in user's side of an appointment: "PATIENT",
// "DOCTOR" or null. Other roles are never participants.
const participantRole = async (user, appointment) => {
    if (user.role === "PATIENT") {
        const patient = await Patient.findOne({ userId: user.userId }).select("_id");
        return patient && appointment.patientId.equals(patient._id) ? "PATIENT" : null;
    }

    if (user.role === "DOCTOR") {
        const doctor = await Doctor.findOne({ userId: user.userId }).select("_id");
        return doctor && appointment.doctorId.equals(doctor._id) ? "DOCTOR" : null;
    }

    return null;
};

// Loads a VIDEO appointment the user takes part in. Status and time are
// checked separately so read-only screens can still show the record.
const loadVideoAppointment = async (user, appointmentId) => {
    if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
        throw consultError("Invalid appointmentId", 400, "INVALID_ID");
    }

    const appointment = await Appointment.findById(appointmentId);

    if (!appointment) {
        throw consultError("Appointment not found", 404, "NOT_FOUND");
    }

    const role = await participantRole(user, appointment);

    if (!role) {
        throw consultError(
            "Only the appointment's patient and doctor can join this consultation",
            403,
            "NOT_PARTICIPANT"
        );
    }

    if (appointment.mode !== "VIDEO") {
        throw consultError(
            "This is an in-person appointment, not a video consultation",
            400,
            "NOT_VIDEO"
        );
    }

    return { appointment, role, window: consultWindow(appointment) };
};

// Throws unless the call can happen right now: CONFIRMED, inside the
// window. Used by join, ICE credentials and the in-call checkpoints.
const assertCallOpen = ({ appointment, window }, now = new Date()) => {
    if (appointment.status !== "CONFIRMED") {
        throw consultError(
            appointment.status === "PENDING"
                ? "The doctor hasn't confirmed this appointment yet"
                : `This appointment is ${appointment.status.toLowerCase()}`,
            409,
            "NOT_CONFIRMED"
        );
    }

    if (now < window.opensAt) {
        throw consultError(
            "The consultation room opens 15 minutes before the appointment",
            403,
            "TOO_EARLY"
        );
    }

    if (now > window.closesAt) {
        throw consultError(
            "The consultation window for this appointment has closed",
            403,
            "TOO_LATE"
        );
    }
};

const getCallContext = async (user, appointmentId, now = new Date()) => {
    const context = await loadVideoAppointment(user, appointmentId);
    assertCallOpen(context, now);
    return context;
};

module.exports = {
    OPENS_BEFORE_MS,
    CLOSES_AFTER_MS,
    consultError,
    roomFor,
    consultWindow,
    participantRole,
    loadVideoAppointment,
    assertCallOpen,
    getCallContext,
};
