// Appointments written straight to the database, so tests can place them
// at any time (past, now, outside the call window) and in any status.
const Appointment = require("../../src/modules/appointments/appointment.model");
const { createPatient, createHospital, createDoctor } = require("./factory");

const MINUTE = 60000;

let offset = 0;

// The unique-slot index needs distinct times per doctor; a millisecond
// nudge keeps "now + 5 minutes" appointments from colliding.
const createAppointmentAt = async (
    { patient, doctor, hospital },
    startsInMinutes,
    overrides = {}
) => {
    offset += 1;

    return Appointment.create({
        patientId: patient.profile._id,
        doctorId: doctor.profile._id,
        hospitalId: hospital.profile._id,
        appointmentDate: new Date(Date.now() + startsInMinutes * MINUTE + offset),
        reason: "Follow-up for blood pressure",
        status: "CONFIRMED",
        mode: "VIDEO",
        durationMinutes: 15,
        ...overrides,
    });
};

// A hospital, a video-offering doctor and a patient.
const createVideoCast = async () => {
    const hospital = await createHospital();
    const doctor = await createDoctor(hospital, { offersVideo: true });
    const patient = await createPatient();

    return { hospital, doctor, patient };
};

module.exports = {
    MINUTE,
    createAppointmentAt,
    createVideoCast,
};
