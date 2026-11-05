const Hospital = require("./hospital.model");
const { pickFields } = require("../../utils/pickFields");
const { normalizeHfrId } = require("../../utils/abdmIdentifiers");
const { validateEmergencyCapacity } = require("./hospital.validation");
const { rerouteOffersFrom } = require("../emergencies/emergency.service");

// Fields a hospital may set on its own profile. Verification status is
// server-owned and can never come from the request body.
const EDITABLE_FIELDS = [
    "hospitalName",
    "registrationNumber",
    "hospitalType",
    "description",
    "phone",
    "email",
    "website",
    "address",
    "location",
    "specializations",
    "facilities",
    "emergencyAvailable",
    "operatingHours",
    "hfrId",
];

// Stores the HFR id in its canonical form; "" or null clears it. The
// controller has already rejected malformed values.
const normalizeRegistryId = (data) => {
    if (data.hfrId !== undefined) {
        data.hfrId = data.hfrId ? normalizeHfrId(data.hfrId) : null;
    }

    return data;
};

const createHospitalProfile = async (userId, input) => {
    const data = normalizeRegistryId(pickFields(input, EDITABLE_FIELDS));

    const existingHospital = await Hospital.findOne({ userId });

    if (existingHospital) {
        const error = new Error("Hospital profile already exists");
        error.statusCode = 409;
        throw error;
    }

    const existingRegistration = await Hospital.findOne({
        registrationNumber: data.registrationNumber.trim(),
    });

    if (existingRegistration) {
        const error = new Error(
            "A hospital profile with this registration number already exists"
        );
        error.statusCode = 409;
        throw error;
    }

    const hospital = await Hospital.create({
        ...data,
        userId,
        registrationNumber: data.registrationNumber.trim(),
    });

    return hospital;
};

const getHospitalProfile = async (userId) => {
    const hospital = await Hospital.findOne({ userId });

    if (!hospital) {
        const error = new Error("Hospital profile not found");
        error.statusCode = 404;
        throw error;
    }

    return hospital;
};

const updateHospitalProfile = async (userId, input) => {
    const data = normalizeRegistryId(pickFields(input, EDITABLE_FIELDS));

    if (data.registrationNumber) {
        const existingRegistration = await Hospital.findOne({
            registrationNumber: data.registrationNumber.trim(),
            userId: { $ne: userId },
        });

        if (existingRegistration) {
            const error = new Error(
                "A hospital profile with this registration number already exists"
            );
            error.statusCode = 409;
            throw error;
        }

        data.registrationNumber = data.registrationNumber.trim();
    }

    const current = await Hospital.findOne({ userId });

    if (!current) {
        const error = new Error("Hospital profile not found");
        error.statusCode = 404;
        throw error;
    }

    const update = { ...data };

    // A different registration number is a different legal entity.
    if (
        data.registrationNumber !== undefined &&
        data.registrationNumber !== current.registrationNumber
    ) {
        Object.assign(update, {
            isVerified: false,
            verificationStatus: "PENDING",
            verifiedAt: null,
            verifiedBy: null,
            verificationNote:
                "Re-verification required after registration change",
        });
    }

    const hospital = await Hospital.findOneAndUpdate(
        { userId },
        { $set: update },
        {
            new: true,
            runValidators: true,
        }
    );

    if (!hospital) {
        const error = new Error("Hospital profile not found");
        error.statusCode = 404;
        throw error;
    }

    return hospital;
};

// Live ER capacity. Switching acceptingEmergencies off hands any SOS still
// waiting on this hospital to the next one straight away.
const updateEmergencyCapacity = async (userId, input = {}) => {
    const validation = validateEmergencyCapacity(input);

    if (!validation.isValid) {
        const error = new Error("Validation failed");
        error.statusCode = 400;
        error.details = validation.errors;
        throw error;
    }

    const update = { "emergencyCapacity.updatedAt": new Date() };

    for (const field of ["erBedsAvailable", "icuBedsAvailable", "acceptingEmergencies"]) {
        if (input[field] !== undefined) {
            update[`emergencyCapacity.${field}`] = input[field];
        }
    }

    const hospital = await Hospital.findOneAndUpdate(
        { userId },
        { $set: update },
        { returnDocument: "after", runValidators: true }
    );

    if (!hospital) {
        const error = new Error("Hospital profile not found");
        error.statusCode = 404;
        throw error;
    }

    if (hospital.emergencyCapacity.acceptingEmergencies === false) {
        await rerouteOffersFrom(hospital._id);
    }

    return hospital.emergencyCapacity;
};

module.exports = {
    createHospitalProfile,
    getHospitalProfile,
    updateHospitalProfile,
    updateEmergencyCapacity,
};
