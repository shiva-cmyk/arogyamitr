const mongoose = require("mongoose");
const Emergency = require("./emergency.model");
const Patient = require("../patients/patient.model");
const Hospital = require("../hospitals/hospital.model");
const Ambulance = require("../ambulances/ambulance.model");
const {
    validateCreateEmergency,
    validateObjectId,
} = require("./emergency.validation");

const createEmergency = async (userId, data) => {
    const errors = validateCreateEmergency(data);

    if (Object.keys(errors).length > 0) {
        const error = new Error("Invalid emergency request");
        error.statusCode = 400;
        error.details = errors;
        throw error;
    }

    const patient = await Patient.findOne({ userId });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const emergency = await Emergency.create({
        patientId: patient._id,
        patientLocation: {
            type: "Point",
            coordinates: data.patientLocation.coordinates,
        },
        emergencyType: data.emergencyType || "MEDICAL",
        description: data.description || undefined,
    });

    return emergency;
};

const getMyEmergencies = async (userId) => {
    const patient = await Patient.findOne({ userId });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    return Emergency.find({
        patientId: patient._id,
    })
        .populate("hospitalId")
        .sort({ createdAt: -1 });
};

const getEmergencyById = async (userId, emergencyId) => {
    if (!validateObjectId(emergencyId)) {
        const error = new Error(
            "Invalid emergencyId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    const patient = await Patient.findOne({ userId });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const emergency = await Emergency.findOne({
        _id: emergencyId,
        patientId: patient._id,
    })
        .populate("hospitalId")
        .populate("ambulanceId");

    if (!emergency) {
        const error = new Error("Emergency request not found");
        error.statusCode = 404;
        throw error;
    }

    return emergency;
};

const cancelEmergency = async (userId, emergencyId, reason) => {
    if (!validateObjectId(emergencyId)) {
        const error = new Error(
            "Invalid emergencyId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    const patient = await Patient.findOne({ userId });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const emergency = await Emergency.findOne({
        _id: emergencyId,
        patientId: patient._id,
    });

    if (!emergency) {
        const error = new Error("Emergency request not found");
        error.statusCode = 404;
        throw error;
    }

    const nonCancellableStatuses = [
        "COMPLETED",
        "CANCELLED",
        "PATIENT_PICKED_UP",
        "HOSPITAL_ARRIVED",
    ];

    if (nonCancellableStatuses.includes(emergency.status)) {
        const error = new Error(
            `Emergency cannot be cancelled in ${emergency.status} status`
        );
        error.statusCode = 400;
        throw error;
    }

    emergency.status = "CANCELLED";
    emergency.cancelledAt = new Date();
    emergency.cancellationReason = reason || "Cancelled by patient";

    await emergency.save();

    return emergency;
};

const findNearbyHospitals = async (userId, emergencyId, maxDistance = 10000) => {
    if (!validateObjectId(emergencyId)) {
        const error = new Error(
            "Invalid emergencyId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    const patient = await Patient.findOne({ userId });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const emergency = await Emergency.findOne({
        _id: emergencyId,
        patientId: patient._id,
    });

    if (!emergency) {
        const error = new Error("Emergency request not found");
        error.statusCode = 404;
        throw error;
    }

    const [longitude, latitude] = emergency.patientLocation.coordinates;

    const hospitals = await Hospital.find({
        emergencyAvailable: true,
        location: {
            $near: {
                $geometry: {
                    type: "Point",
                    coordinates: [longitude, latitude],
                },
                $maxDistance: maxDistance,
            },
        },
    }).limit(10);

    return hospitals;
};



const respondToEmergency = async (userId, emergencyId, action) => {
    if (!validateObjectId(emergencyId)) {
        const error = new Error(
            "Invalid emergencyId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    if (!["ACCEPT", "REJECT"].includes(action)) {
        const error = new Error(
            "Invalid action. Use ACCEPT or REJECT."
        );
        error.statusCode = 400;
        throw error;
    }

    const hospital = await Hospital.findOne({ userId });

    if (!hospital) {
        const error = new Error("Hospital profile not found");
        error.statusCode = 404;
        throw error;
    }

    const emergency = await Emergency.findById(emergencyId);

    if (!emergency) {
        const error = new Error("Emergency request not found");
        error.statusCode = 404;
        throw error;
    }

    if (emergency.status !== "REQUESTED") {
        const error = new Error(
            `Emergency cannot be responded to in ${emergency.status} status`
        );
        error.statusCode = 400;
        throw error;
    }

    if (action === "ACCEPT") {
        emergency.status = "HOSPITAL_ACCEPTED";
        emergency.hospitalId = hospital._id;
        emergency.hospitalAcceptedAt = new Date();
    } else {
        emergency.status = "CANCELLED";
        emergency.cancelledAt = new Date();
        emergency.cancellationReason = "Rejected by hospital";
    }

    await emergency.save();

    return emergency;
};

module.exports = {
    createEmergency,
    getMyEmergencies,
    getEmergencyById,
    cancelEmergency,
    findNearbyHospitals,
    respondToEmergency,
};