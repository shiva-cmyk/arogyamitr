// Domain events -> user notifications. Each trigger resolves who should be
// told and never throws: a failed notification must not undo the action.
const { notify } = require("./notification.service");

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
        title: "New appointment request",
        body: `Requested for ${appointment.appointmentDate.toISOString()}`,
        data: { appointmentId: appointment._id },
    });
});

const STATUS_TEXT = {
    CONFIRMED: "Your appointment is confirmed",
    REJECTED: "Your appointment request was declined",
    CANCELLED: "An appointment was cancelled",
    COMPLETED: "Your consultation is complete",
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
            title: STATUS_TEXT[appointment.status] || "Appointment updated",
            body: appointment.cancellationReason,
            data: { appointmentId: appointment._id },
        });
    }
);

const prescriptionIssued = safely("prescriptionIssued", async (prescription) => {
    await notify(await userIdOf(Patient, prescription.patientId), {
        type: "PRESCRIPTION_ISSUED",
        title: "New prescription from your doctor",
        body: prescription.diagnosis,
        data: { prescriptionId: prescription._id },
    });
});

const recordsShared = safely("recordsShared", async (grant) => {
    await notify(await userIdOf(Doctor, grant.doctorId), {
        type: "RECORDS_SHARED",
        title: "A patient shared their health records with you",
        body: `Access until ${grant.expiresAt.toISOString().slice(0, 10)}`,
        data: { patientId: grant.patientId, grantId: grant._id },
    });
});

const emergencyIncoming = safely("emergencyIncoming", async (hospitalId, emergency) => {
    await notify(await userIdOf(Hospital, hospitalId), {
        type: "EMERGENCY_INCOMING",
        title: `🚨 Incoming SOS: ${emergency.emergencyType}`,
        body: emergency.description,
        priority: "CRITICAL",
        data: { emergencyId: emergency._id },
    });
});

const EMERGENCY_TEXT = {
    HOSPITAL_ACCEPTED: "A hospital accepted your emergency",
    AMBULANCE_DISPATCHED: "Your ambulance is on the way",
    ARRIVING: "Your ambulance is arriving",
    COMPLETED: "Emergency completed. Wishing you a quick recovery",
};

const emergencyUpdated = safely("emergencyUpdated", async (emergency) => {
    const patientUserId = await userIdOf(Patient, emergency.patientId);

    if (
        emergency.status === "REQUESTED" &&
        emergency.routingStatus === "NO_HOSPITAL_AVAILABLE"
    ) {
        await notify(patientUserId, {
            type: "EMERGENCY_NO_HOSPITAL",
            title: "No hospital is available nearby. Call 108 or 112 now",
            body: "Your SOS is still open and we will keep it active.",
            priority: "CRITICAL",
            data: { emergencyId: emergency._id, call: ["108", "112"] },
        });
        return;
    }

    if (EMERGENCY_TEXT[emergency.status]) {
        await notify(patientUserId, {
            type: `EMERGENCY_${emergency.status}`,
            title: EMERGENCY_TEXT[emergency.status],
            priority: "HIGH",
            data: { emergencyId: emergency._id },
        });
    }
});

const verificationDecided = safely("verificationDecided", async (doc, kind) => {
    const approved = doc.verificationStatus === "VERIFIED";

    await notify(doc.userId, {
        type: approved ? `${kind}_VERIFIED` : `${kind}_REJECTED`,
        title: approved
            ? "Your profile has been verified"
            : "Your verification was not approved",
        body: doc.verificationNote,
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
