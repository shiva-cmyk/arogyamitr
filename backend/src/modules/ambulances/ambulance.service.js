const Ambulance = require("./ambulance.model");
const Hospital = require("../hospitals/hospital.model");
const {
    validateCreateAmbulance,
    validateObjectId,
} = require("./ambulance.validation");

const createAmbulance = async (userId, data) => {
    const errors = validateCreateAmbulance(data);

    if (Object.keys(errors).length > 0) {
        const error = new Error("Validation failed");
        error.statusCode = 400;
        error.details = errors;
        throw error;
    }

    const hospital = await Hospital.findOne({ userId });

    if (!hospital) {
        const error = new Error("Hospital profile not found");
        error.statusCode = 404;
        throw error;
    }

    const existingAmbulance = await Ambulance.findOne({
        vehicleNumber: data.vehicleNumber.trim().toUpperCase(),
    });

    if (existingAmbulance) {
        const error = new Error(
            "An ambulance with this vehicle number already exists"
        );
        error.statusCode = 409;
        throw error;
    }

    const ambulance = await Ambulance.create({
        hospitalId: hospital._id,
        vehicleNumber: data.vehicleNumber.trim().toUpperCase(),
        driverName: data.driverName.trim(),
        driverPhone: data.driverPhone.trim(),
        currentLocation: data.currentLocation || {
            type: "Point",
            coordinates: hospital.location?.coordinates || [0, 0],
        },
    });

    return ambulance;
};

const getHospitalAmbulances = async (userId) => {
    const hospital = await Hospital.findOne({ userId });

    if (!hospital) {
        const error = new Error("Hospital profile not found");
        error.statusCode = 404;
        throw error;
    }

    return Ambulance.find({
        hospitalId: hospital._id,
    }).sort({ createdAt: -1 });
};

const getAmbulanceById = async (userId, ambulanceId) => {
    if (!validateObjectId(ambulanceId)) {
        const error = new Error(
            "Invalid ambulanceId. Expected MongoDB ObjectId."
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

    const ambulance = await Ambulance.findOne({
        _id: ambulanceId,
        hospitalId: hospital._id,
    });

    if (!ambulance) {
        const error = new Error("Ambulance not found");
        error.statusCode = 404;
        throw error;
    }

    return ambulance;
};


const assignAmbulanceToEmergency = async (
    userId,
    ambulanceId,
    emergencyId
) => {
    if (!validateObjectId(ambulanceId)) {
        const error = new Error(
            "Invalid ambulanceId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    if (!validateObjectId(emergencyId)) {
        const error = new Error(
            "Invalid emergencyId. Expected MongoDB ObjectId."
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

    const emergency = await require("../emergencies/emergency.model").findById(
        emergencyId
    );

    if (!emergency) {
        const error = new Error("Emergency request not found");
        error.statusCode = 404;
        throw error;
    }

    if (emergency.status !== "HOSPITAL_ACCEPTED") {
        const error = new Error(
            `Ambulance cannot be assigned in ${emergency.status} status`
        );
        error.statusCode = 400;
        throw error;
    }

    if (!emergency.hospitalId.equals(hospital._id)) {
        const error = new Error(
            "This emergency was not accepted by your hospital"
        );
        error.statusCode = 403;
        throw error;
    }

    const ambulance = await Ambulance.findOne({
        _id: ambulanceId,
        hospitalId: hospital._id,
    });

    if (!ambulance) {
        const error = new Error(
            "Ambulance not found under this hospital"
        );
        error.statusCode = 404;
        throw error;
    }

    if (ambulance.status !== "AVAILABLE") {
        const error = new Error(
            `Ambulance is not available. Current status: ${ambulance.status}`
        );
        error.statusCode = 400;
        throw error;
    }

    ambulance.status = "ASSIGNED";
    ambulance.assignedEmergencyId = emergency._id;

    emergency.status = "AMBULANCE_ASSIGNED";
    emergency.ambulanceId = ambulance._id;
    emergency.ambulanceAssignedAt = new Date();

    await ambulance.save();
    await emergency.save();

    return {
        emergency,
        ambulance,
    };
};

module.exports = {
    createAmbulance,
    getHospitalAmbulances,
    getAmbulanceById,
    assignAmbulanceToEmergency,
};