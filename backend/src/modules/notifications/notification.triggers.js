// Domain events -> user notifications. Each trigger resolves who should be
// told and never throws: a failed notification must not undo the action.
// Texts are i18n messages, rendered by notify() in the recipient's language.
const { notify } = require("./notification.service");
const { msg, dateOnly } = require("../../i18n");

const Patient = require("../patients/patient.model");
const Doctor = require("../doctors/doctor.model");
const Hospital = require("../hospitals/hospital.model");

const userIdOf = async (Model, id) =>
    id ? (await Model.findById(id).select("userId").lean())?.userId : null;

const safely = (name, fn) => async (...args) => {
    try {
        await fn(...args);
    } catch (error) {
        console.error(`Notification trigger ${name} failed:`, error.message);
    }
};

const appointmentRequested = safely("appointmentRequested", async (appointment) => {
    await notify(await userIdOf(Doctor, appointment.doctorId), {
        type: "APPOINTMENT_REQUESTED",
        title: msg("appointment.requested.title"),
        body: msg("appointment.requested.body", { date: appointment.appointmentDate }),
        data: { appointmentId: appointment._id },
    });
});

const STATUS_TEXT = {
    CONFIRMED: "appointment.confirmed.title",
    REJECTED: "appointment.rejected.title",
    CANCELLED: "appointment.cancelled.title",
    COMPLETED: "appointment.completed.title",
};

const appointmentStatusChanged = safely(
    "appointmentStatusChanged",
    async (appointment, actorRole) => {
        // Tell the other side of the appointment.
        const recipient =
            actorRole === "PATIENT"
                ? await userIdOf(Doctor, appointment.doctorId)
                : await userIdOf(Patient, appointment.patientId);

        await notify(recipient, {
            type: `APPOINTMENT_${appointment.status}`,
            title: msg(STATUS_TEXT[appointment.status] || "appointment.updated.title"),
            body: appointment.cancellationReason, // the person's own words, not translated
            data: { appointmentId: appointment._id },
        });
    }
);

const prescriptionIssued = safely("prescriptionIssued", async (prescription) => {
    await notify(await userIdOf(Patient, prescription.patientId), {
        type: "PRESCRIPTION_ISSUED",
        title: msg("prescription.issued.title"),
        body: prescription.diagnosis, // the doctor's words
        data: { prescriptionId: prescription._id },
    });
});

const recordsShared = safely("recordsShared", async (grant) => {
    await notify(await userIdOf(Doctor, grant.doctorId), {
        type: "RECORDS_SHARED",
        title: msg("consent.recordsShared.title"),
        body: msg("consent.recordsShared.body", { date: dateOnly(grant.expiresAt) }),
        data: { patientId: grant.patientId, grantId: grant._id },
    });
});

const emergencyIncoming = safely("emergencyIncoming", async (hospitalId, emergency) => {
    await notify(await userIdOf(Hospital, hospitalId), {
        type: "EMERGENCY_INCOMING",
        title: msg("emergency.incoming.title", {
            type: msg(`emergency.type.${emergency.emergencyType || "OTHER"}`),
        }),
        body: emergency.description, // the patient's words
        priority: "CRITICAL",
        data: { emergencyId: emergency._id },
    });
});

const EMERGENCY_TEXT = {
    HOSPITAL_ACCEPTED: "emergency.hospitalAccepted.title",
    AMBULANCE_DISPATCHED: "emergency.ambulanceDispatched.title",
    ARRIVING: "emergency.arriving.title",
    COMPLETED: "emergency.completed.title",
};

const emergencyUpdated = safely("emergencyUpdated", async (emergency) => {
    const patientUserId = await userIdOf(Patient, emergency.patientId);

    if (
        emergency.status === "REQUESTED" &&
        emergency.routingStatus === "NO_HOSPITAL_AVAILABLE"
    ) {
        await notify(patientUserId, {
            type: "EMERGENCY_NO_HOSPITAL",
            title: msg("emergency.noHospital.title"),
            body: msg("emergency.noHospital.body"),
            priority: "CRITICAL",
            data: { emergencyId: emergency._id, call: ["108", "112"] },
        });
        return;
    }

    if (EMERGENCY_TEXT[emergency.status]) {
        await notify(patientUserId, {
            type: `EMERGENCY_${emergency.status}`,
            title: msg(EMERGENCY_TEXT[emergency.status]),
            priority: "HIGH",
            data: { emergencyId: emergency._id },
        });
    }
});

const verificationDecided = safely("verificationDecided", async (doc, kind) => {
    const approved = doc.verificationStatus === "VERIFIED";

    await notify(doc.userId, {
        type: approved ? `${kind}_VERIFIED` : `${kind}_REJECTED`,
        title: msg(approved ? "verification.approved.title" : "verification.rejected.title"),
        body: doc.verificationNote, // the reviewer's words
    });
});

module.exports = {
    appointmentRequested,
    appointmentStatusChanged,
    prescriptionIssued,
    recordsShared,
    emergencyIncoming,
    emergencyUpdated,
    verificationDecided,
};
