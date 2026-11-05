// SMS to the patient's emergency contact at the key moments of an SOS.
// Like notification.triggers.js, every trigger swallows its own errors: an
// SMS is an extra channel and must never undo or delay the emergency flow.
// Messages stay short and carry no medical details (privacy).
//
// The contact is usually not a user, so texts are written in the patient's
// preferred language (for a dependant, their guardian's): the family most
// likely shares it. "108 or 112" stays in digits in every language.
const Emergency = require("./emergency.model");
const Patient = require("../patients/patient.model");
const { sendSms } = require("../../services/sms");
const { t, msg, languageForPatient } = require("../../i18n");

const safely = (name, fn) => async (...args) => {
    try {
        await fn(...args);
    } catch (error) {
        console.error(`SMS trigger ${name} failed:`, error.message);
    }
};

const mapsLink = (location) => {
    const [lng, lat] = location?.coordinates || [];

    return typeof lat === "number" && typeof lng === "number"
        ? `https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}`
        : null;
};

// The patient's name, their emergency contact's phone (if any) and the
// language to write in.
const contactFor = async (emergency) => {
    const patient = await Patient.findById(emergency.patientId)
        .select("userId managedBy emergencyContact")
        .populate("userId", "name preferredLanguage")
        .lean();

    return {
        phone: patient?.emergencyContact?.phone || null,
        name: patient?.userId?.name || null,
        language: await languageForPatient(patient),
    };
};

// buildParts(name) returns the message's sentences as i18n messages (or
// strings), joined with spaces in the contact's language.
const textTo = async (emergency, buildParts) => {
    const contact = await contactFor(emergency);

    if (!contact.phone) {
        return;
    }

    const name = contact.name || msg("sms.yourFamilyMember");
    const text = buildParts(name)
        .filter(Boolean)
        .map((part) => (typeof part === "string" ? part : t(contact.language, part.key, part.params)))
        .join(" ");

    await sendSms(contact.phone, `Arogya Mitra: ${text}`);
};

const sosRaised = safely("sosRaised", (emergency) =>
    textTo(emergency, (name) => {
        const link = mapsLink(emergency.patientLocation);
        return [link ? msg("sms.sosRaisedAt", { name, link }) : msg("sms.sosRaised", { name })];
    })
);

const hospitalAccepted = safely("hospitalAccepted", (emergency, hospital) =>
    textTo(emergency, (name) => [
        msg("sms.hospitalAccepted", {
            hospital: hospital?.hospitalName || msg("sms.aHospital"),
            name,
        }),
        hospital?.phone && msg("sms.hospitalPhone", { phone: hospital.phone }),
    ])
);

const ambulanceDispatched = safely("ambulanceDispatched", (emergency, ambulance) =>
    textTo(emergency, (name) => [
        msg("sms.ambulanceOnTheWay", {
            vehicle: ambulance?.vehicleNumber
                ? msg("sms.ambulanceNumbered", { number: ambulance.vehicleNumber })
                : msg("sms.anAmbulance"),
            name,
        }),
        ambulance?.driverPhone && msg("sms.driverPhone", { phone: ambulance.driverPhone }),
    ])
);

// Sent at most once per emergency: the claim on noHospitalSmsSentAt is
// atomic, so concurrent routers (or server instances) can't double-send.
// The "call 108 or 112" instruction comes before the location link, so a
// long (Unicode) message can never lose it to truncation.
const noHospitalAvailable = safely("noHospitalAvailable", async (emergency) => {
    const claimed = await Emergency.updateOne(
        { _id: emergency._id, noHospitalSmsSentAt: null },
        { $set: { noHospitalSmsSentAt: new Date() } }
    );

    if (claimed.modifiedCount !== 1) {
        return;
    }

    await textTo(emergency, (name) => {
        const link = mapsLink(emergency.patientLocation);
        return [msg("sms.noHospital", { name }), link && msg("sms.location", { link })];
    });
});

module.exports = {
    sosRaised,
    hospitalAccepted,
    ambulanceDispatched,
    noHospitalAvailable,
};
