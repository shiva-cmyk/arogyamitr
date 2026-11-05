const mongoose = require("mongoose");

const Consultation = require("./consultation.model");
const {
    consultError,
    roomFor,
    loadVideoAppointment,
    assertCallOpen,
    getCallContext,
} = require("./consultation.access");
const { buildIceServers } = require("./consultation.ice");
const { updateAppointmentStatus } = require("../appointments/appointment.service");
const Patient = require("../patients/patient.model");
const Doctor = require("../doctors/doctor.model");
const { emitToRoom } = require("../../config/socket");

const MAX_NOTES_LENGTH = 2000;

// Creates the record the first time anyone touches the consultation.
// Two simultaneous first touches race on the unique index; the loser
// simply reads the winner's document.
const ensureConsultation = async (appointment) => {
    const filter = { appointmentId: appointment._id };
    const update = {
        $setOnInsert: {
            patientId: appointment.patientId,
            doctorId: appointment.doctorId,
        },
    };

    try {
        return await Consultation.findOneAndUpdate(filter, update, {
            upsert: true,
            returnDocument: "after",
        });
    } catch (error) {
        if (error.code === 11000) {
            return Consultation.findOne(filter);
        }

        throw error;
    }
};

const nameOf = async (Model, id) => {
    const doc = await Model.findById(id)
        .select("userId")
        .populate("userId", "name")
        .lean();

    return doc?.userId?.name || null;
};

// What each side sees. The doctor's working notes stay with the doctor.
const consultationView = (consultation, role) => {
    if (!consultation) {
        return null;
    }

    const view = {
        startedAt: consultation.startedAt,
        endedAt: consultation.endedAt,
        durationSeconds: consultation.durationSeconds,
        patientJoinedAt: consultation.patientJoinedAt,
        doctorJoinedAt: consultation.doctorJoinedAt,
        patientConsentRecordedAt: consultation.patientConsentRecordedAt,
        patientIdentityConfirmedAt: consultation.patientIdentityConfirmedAt,
    };

    if (role === "DOCTOR") {
        view.doctorNotes = consultation.doctorNotes || "";
        view.participants = consultation.participants;
    }

    return view;
};

// GET /api/consultations/:appointmentId
const getConsultation = async (user, appointmentId, now = new Date()) => {
    const { appointment, role, window } = await loadVideoAppointment(user, appointmentId);
    const consultation = await Consultation.findOne({ appointmentId: appointment._id });

    let canJoin = true;
    let reason = null;

    try {
        assertCallOpen({ appointment, window }, now);
    } catch (error) {
        canJoin = false;
        reason = { code: error.code, message: error.message };
    }

    return {
        role,
        appointment: {
            _id: appointment._id,
            status: appointment.status,
            mode: appointment.mode,
            appointmentDate: appointment.appointmentDate,
            durationMinutes: appointment.durationMinutes,
            reason: appointment.reason,
            patientId: appointment.patientId,
            doctorId: appointment.doctorId,
            hospitalId: appointment.hospitalId,
            patientName: await nameOf(Patient, appointment.patientId),
            doctorName: await nameOf(Doctor, appointment.doctorId),
        },
        window: { ...window, canJoin, reason },
        consultation: consultationView(consultation, role),
    };
};

const requireRole = (context, role) => {
    if (context.role !== role) {
        throw consultError(
            role === "PATIENT"
                ? "Only the patient can give this consent"
                : "Only the doctor can do this",
            403,
            "WRONG_ROLE"
        );
    }
};

// POST /api/consultations/:appointmentId/consent
// Recorded once; the first timestamp is kept.
const recordPatientConsent = async (user, appointmentId, body = {}) => {
    if (body.consent !== true) {
        const error = consultError("Consent is required to join a video consultation", 400, "CONSENT_REQUIRED");
        error.details = { consent: "Tick the box to consent to a video consultation" };
        throw error;
    }

    const context = await getCallContext(user, appointmentId);
    requireRole(context, "PATIENT");

    await ensureConsultation(context.appointment);

    const consultation = await Consultation.findOneAndUpdate(
        { appointmentId: context.appointment._id, patientConsentRecordedAt: null },
        { $set: { patientConsentRecordedAt: new Date() } },
        { returnDocument: "after" }
    ) || (await Consultation.findOne({ appointmentId: context.appointment._id }));

    return consultationView(consultation, "PATIENT");
};

// POST /api/consultations/:appointmentId/identity
// The doctor confirms, on camera, that the person is the patient.
const confirmPatientIdentity = async (user, appointmentId, body = {}) => {
    if (body.confirmed !== true) {
        const error = consultError("Confirm the patient's identity", 400, "IDENTITY_REQUIRED");
        error.details = { confirmed: "Tick the box once you have confirmed who the patient is" };
        throw error;
    }

    const context = await getCallContext(user, appointmentId);
    requireRole(context, "DOCTOR");

    const existing = await Consultation.findOne({ appointmentId: context.appointment._id });

    if (!existing?.patientJoinedAt) {
        throw consultError(
            "The patient hasn't joined yet. Confirm their identity once you can see them.",
            409,
            "PATIENT_NOT_JOINED"
        );
    }

    const consultation = await Consultation.findOneAndUpdate(
        { _id: existing._id, patientIdentityConfirmedAt: null },
        { $set: { patientIdentityConfirmedAt: new Date() } },
        { returnDocument: "after" }
    ) || (await Consultation.findById(existing._id));

    return consultationView(consultation, "DOCTOR");
};

const validateNotes = (doctorNotes) => {
    if (
        doctorNotes !== undefined &&
        (typeof doctorNotes !== "string" || doctorNotes.length > MAX_NOTES_LENGTH)
    ) {
        const error = consultError("Validation failed", 400, "VALIDATION");
        error.details = {
            doctorNotes: `Notes must be text of at most ${MAX_NOTES_LENGTH} characters`,
        };
        throw error;
    }
};

// PUT /api/consultations/:appointmentId/notes
const saveDoctorNotes = async (user, appointmentId, { doctorNotes } = {}) => {
    validateNotes(doctorNotes ?? null);

    const context = await loadVideoAppointment(user, appointmentId);
    requireRole(context, "DOCTOR");

    if (!["CONFIRMED", "COMPLETED"].includes(context.appointment.status)) {
        throw consultError(
            `Notes can't be added to a ${context.appointment.status.toLowerCase()} appointment`,
            409,
            "NOT_CONFIRMED"
        );
    }

    await ensureConsultation(context.appointment);

    const consultation = await Consultation.findOneAndUpdate(
        { appointmentId: context.appointment._id },
        { $set: { doctorNotes: doctorNotes.trim() } },
        { returnDocument: "after", runValidators: true }
    );

    return consultationView(consultation, "DOCTOR");
};

// POST /api/consultations/:appointmentId/complete
// Closes the call and marks the appointment COMPLETED, through the normal
// guarded status transition (so notifications and races behave the same).
const completeConsultation = async (user, appointmentId, { doctorNotes } = {}) => {
    validateNotes(doctorNotes);

    const context = await loadVideoAppointment(user, appointmentId);
    requireRole(context, "DOCTOR");

    const consultation = await ensureConsultation(context.appointment);

    if (consultation.startedAt && !consultation.patientIdentityConfirmedAt) {
        const error = consultError(
            "Confirm the patient's identity before completing the consultation",
            409,
            "IDENTITY_REQUIRED"
        );
        error.details = { confirmed: "Confirm the patient's identity first" };
        throw error;
    }

    const notes = doctorNotes?.trim();
    const appointment = await updateAppointmentStatus(
        context.appointment._id,
        user.userId,
        "DOCTOR",
        {
            status: "COMPLETED",
            // The appointment keeps a short copy; the full notes live here.
            doctorNotes: notes ? notes.slice(0, 1000) : undefined,
        }
    );

    const now = new Date();
    const changes = {};

    if (notes) {
        changes.doctorNotes = notes;
    }

    if (consultation.startedAt && !consultation.endedAt) {
        changes.endedAt = now;
        changes.durationSeconds = Math.round((now - consultation.startedAt) / 1000);
    }

    const updated = await Consultation.findByIdAndUpdate(
        consultation._id,
        { $set: changes },
        { returnDocument: "after", runValidators: true }
    );

    emitToRoom(roomFor(appointment._id), "consult:ended", {
        appointmentId: String(appointment._id),
        status: appointment.status,
    });

    return { appointment, consultation: consultationView(updated, "DOCTOR") };
};

// GET /api/consultations/:appointmentId/ice-servers
const getIceServers = async (user, appointmentId) => {
    await getCallContext(user, appointmentId);
    return buildIceServers(user.userId);
};

// Socket side: a participant entered the room. `peerPresent` is true when
// the other side was already there, which starts (or resumes) the call.
const markJoined = async (appointment, { role, userId, peerPresent }, now = new Date()) => {
    const consultation = await ensureConsultation(appointment);
    const field = role === "PATIENT" ? "patientJoinedAt" : "doctorJoinedAt";

    const set = {};

    if (!consultation[field]) {
        set[field] = now;
    }

    if (peerPresent) {
        if (!consultation.startedAt) {
            set.startedAt = now;
        }

        // Back together after a drop: the call is live again.
        set.endedAt = null;
        set.durationSeconds = null;
    }

    return Consultation.findByIdAndUpdate(
        consultation._id,
        {
            $set: set,
            $push: { participants: { role, userId, joinedAt: now, leftAt: null } },
        },
        { returnDocument: "after" }
    );
};

// Socket side: a participant left. `wasPair` is true when the other side
// is still in the room, i.e. the live call just ended (for now).
const markLeft = async (appointmentId, { userId, wasPair }, now = new Date()) => {
    const consultation = await Consultation.findOne({ appointmentId });

    if (!consultation) {
        return null;
    }

    const set = { "participants.$[open].leftAt": now };

    if (wasPair && consultation.startedAt) {
        set.endedAt = now;
        set.durationSeconds = Math.round((now - consultation.startedAt) / 1000);
    }

    return Consultation.findByIdAndUpdate(
        consultation._id,
        { $set: set },
        {
            arrayFilters: [
                {
                    "open.userId": new mongoose.Types.ObjectId(String(userId)),
                    "open.leftAt": null,
                },
            ],
            returnDocument: "after",
        }
    );
};

module.exports = {
    ensureConsultation,
    getConsultation,
    recordPatientConsent,
    confirmPatientIdentity,
    saveDoctorNotes,
    completeConsultation,
    getIceServers,
    markJoined,
    markLeft,
};
