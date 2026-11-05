// Telemedicine Practice Guidelines 2020 (Board of Governors in supersession
// of MCI), Annexure on prescribing. Applied to prescriptions written for a
// VIDEO appointment; in-person appointments are unaffected.
//
//   List O       safe, commonly used (e.g. paracetamol, ORS): any teleconsult.
//   List A       first-consult drugs (relatively safe): only after a video
//                consultation actually took place (first consult or follow-up).
//   List B       add-on drugs for an existing condition: only in a follow-up,
//                and only if the consultation actually took place.
//   PROHIBITED   Schedule X / NDPS and similar: never via teleconsultation.
const Consultation = require("./consultation.model");
const Appointment = require("../appointments/appointment.model");

const DRUG_LISTS = ["O", "A", "B", "PROHIBITED"];

const MESSAGES = {
    PROHIBITED:
        "Prohibited-list drugs (e.g. Schedule X / NDPS) can't be prescribed through a teleconsultation. See the patient in person.",
    A_NO_VIDEO:
        "List A drugs need a video consultation that actually took place (you and the patient both joined the call).",
    B_NOT_FOLLOW_UP:
        "List B drugs can only be prescribed in a follow-up: this patient has no earlier completed consultation with you.",
    B_NO_CONSULT:
        "List B drugs need the follow-up consultation to have actually taken place (you and the patient both joined the call).",
};

// Facts the rules depend on, fetched once per prescription.
const telemedicineFacts = async (appointment) => {
    const [consultation, previous] = await Promise.all([
        Consultation.findOne({ appointmentId: appointment._id }).select("startedAt"),
        Appointment.exists({
            _id: { $ne: appointment._id },
            patientId: appointment.patientId,
            doctorId: appointment.doctorId,
            status: "COMPLETED",
            appointmentDate: { $lt: appointment.appointmentDate },
        }),
    ]);

    return {
        // Both sides were in the room together at least once.
        videoHappened: Boolean(consultation?.startedAt),
        isFollowUp: Boolean(previous),
    };
};

// Field errors keyed like the validator's ("medicines[2].drugList").
const drugListErrors = (medicines, { videoHappened, isFollowUp }) => {
    const errors = {};

    medicines.forEach((medicine, index) => {
        const key = `medicines[${index}].drugList`;
        const list = medicine?.drugList || "O";

        if (list === "PROHIBITED") {
            errors[key] = MESSAGES.PROHIBITED;
        } else if (list === "A" && !videoHappened) {
            errors[key] = MESSAGES.A_NO_VIDEO;
        } else if (list === "B" && !isFollowUp) {
            errors[key] = MESSAGES.B_NOT_FOLLOW_UP;
        } else if (list === "B" && !videoHappened) {
            errors[key] = MESSAGES.B_NO_CONSULT;
        }
    });

    return errors;
};

// Throws a 400 with per-medicine field errors when a VIDEO appointment's
// prescription breaks the rules.
const assertTelemedicinePrescription = async (appointment, medicines) => {
    if (appointment.mode !== "VIDEO") {
        return;
    }

    const errors = drugListErrors(medicines, await telemedicineFacts(appointment));

    if (Object.keys(errors).length > 0) {
        const error = new Error(
            "Some medicines can't be prescribed through this teleconsultation"
        );
        error.statusCode = 400;
        error.details = errors;
        throw error;
    }
};

module.exports = {
    DRUG_LISTS,
    MESSAGES,
    telemedicineFacts,
    drugListErrors,
    assertTelemedicinePrescription,
};
