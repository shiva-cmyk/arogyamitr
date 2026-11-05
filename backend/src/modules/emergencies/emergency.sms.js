// SMS to the patient's emergency contact at the key moments of an SOS.
// Like notification.triggers.js, every trigger swallows its own errors: an
// SMS is an extra channel and must never undo or delay the emergency flow.
// Messages stay short and carry no medical details (privacy).
const Emergency = require("./emergency.model");
const Patient = require("../patients/patient.model");
const { sendSms } = require("../../services/sms");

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

// The patient's name and their emergency contact's phone, if any.
const contactFor = async (emergency) => {
    const patient = await Patient.findById(emergency.patientId)
        .select("userId emergencyContact")
        .populate("userId", "name")
        .lean();

    return {
        phone: patient?.emergencyContact?.phone || null,
        name: patient?.userId?.name || "Your family member",
    };
};

const textTo = async (emergency, buildMessage) => {
    const contact = await contactFor(emergency);

    if (!contact.phone) {
        return;
    }

    await sendSms(contact.phone, `Arogya Mitra: ${buildMessage(contact.name)}`);
};

const sosRaised = safely("sosRaised", (emergency) =>
    textTo(emergency, (name) => {
        const link = mapsLink(emergency.patientLocation);
        return `${name} raised an SOS${link ? ` at ${link}` : ""}. We are alerting nearby hospitals.`;
    })
);

const hospitalAccepted = safely("hospitalAccepted", (emergency, hospital) =>
    textTo(
        emergency,
        (name) =>
            `${hospital?.hospitalName || "A hospital"} accepted ${name}'s SOS.${
                hospital?.phone ? ` Hospital phone: ${hospital.phone}.` : ""
            }`
    )
);

const ambulanceDispatched = safely("ambulanceDispatched", (emergency, ambulance) =>
    textTo(emergency, (name) => {
        const vehicle = ambulance?.vehicleNumber
            ? `Ambulance ${ambulance.vehicleNumber}`
            : "An ambulance";
        const driver = ambulance?.driverPhone
            ? ` Driver: ${ambulance.driverPhone}.`
            : "";

        return `${vehicle} is on the way to ${name}.${driver}`;
    })
);

// Sent at most once per emergency: the claim on noHospitalSmsSentAt is
// atomic, so concurrent routers (or server instances) can't double-send.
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
        return `No hospital has taken ${name}'s SOS yet. Call 108 or 112 now.${
            link ? ` Location: ${link}` : ""
        }`;
    });
});

module.exports = {
    sosRaised,
    hospitalAccepted,
    ambulanceDispatched,
    noHospitalAvailable,
};
