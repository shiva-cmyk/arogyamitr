const Ambulance = require("./ambulance.model");
const Hospital = require("../hospitals/hospital.model");
const Emergency = require("../emergencies/emergency.model");

const { emitToRoom } = require("../../config/socket");
const {
    publishEmergencyUpdate,
} = require("../emergencies/emergency.events");

const {
    validateCoordinates,
    validateCreateAmbulance,
    validateObjectId,
} = require("./ambulance.validation");

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const getHospitalOrThrow = async (userId) => {
    const hospital = await Hospital.findOne({ userId });

    if (!hospital) {
        throw httpError("Hospital profile not found", 404);
    }

    return hospital;
};

const assertValidAmbulanceId = (ambulanceId) => {
    if (!validateObjectId(ambulanceId)) {
        throw httpError(
            "Invalid ambulanceId. Expected MongoDB ObjectId.",
            400
        );
    }
};

const getHospitalAmbulanceOrThrow = async (hospital, ambulanceId) => {
    const ambulance = await Ambulance.findOne({
        _id: ambulanceId,
        hospitalId: hospital._id,
    });

    if (!ambulance) {
        throw httpError("Ambulance not found under this hospital", 404);
    }

    return ambulance;
};

// Frees an ambulance, but only if it is still on this emergency.
const releaseAmbulance = (ambulanceId, emergencyId) =>
    Ambulance.findOneAndUpdate(
        { _id: ambulanceId, assignedEmergencyId: emergencyId },
        { $set: { status: "AVAILABLE", assignedEmergencyId: null } },
        { returnDocument: "after" }
    );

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

// Assignment touches two documents. Each write is guarded by the state it
// expects, so double-clicks or two dispatchers can't both succeed, and the
// ambulance is released again if the emergency changed in between.
const assignAmbulanceToEmergency = async (
    userId,
    ambulanceId,
    emergencyId
) => {
    assertValidAmbulanceId(ambulanceId);

    if (!validateObjectId(emergencyId)) {
        throw httpError(
            "Invalid emergencyId. Expected MongoDB ObjectId.",
            400
        );
    }

    const hospital = await getHospitalOrThrow(userId);

    const emergency = await Emergency.findById(emergencyId);

    if (!emergency) {
        throw httpError("Emergency request not found", 404);
    }

    if (
        !emergency.hospitalId ||
        !emergency.hospitalId.equals(hospital._id)
    ) {
        throw httpError(
            "This emergency was not accepted by your hospital",
            403
        );
    }

    if (emergency.status !== "HOSPITAL_ACCEPTED") {
        throw httpError(
            `Ambulance cannot be assigned in ${emergency.status} status`,
            400
        );
    }

    const existing = await getHospitalAmbulanceOrThrow(
        hospital,
        ambulanceId
    );

    const ambulance = await Ambulance.findOneAndUpdate(
        { _id: existing._id, status: "AVAILABLE" },
        {
            $set: {
                status: "ASSIGNED",
                assignedEmergencyId: emergency._id,
            },
        },
        { returnDocument: "after" }
    );

    if (!ambulance) {
        throw httpError(
            `Ambulance is not available. Current status: ${existing.status}`,
            400
        );
    }

    const updatedEmergency = await Emergency.findOneAndUpdate(
        {
            _id: emergency._id,
            hospitalId: hospital._id,
            status: "HOSPITAL_ACCEPTED",
        },
        {
            $set: {
                status: "AMBULANCE_ASSIGNED",
                ambulanceId: ambulance._id,
                ambulanceAssignedAt: new Date(),
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedEmergency) {
        await releaseAmbulance(ambulance._id, emergency._id);

        throw httpError(
            "Emergency changed before the ambulance could be assigned",
            409
        );
    }

    publishEmergencyUpdate(updatedEmergency);

    return {
        emergency: updatedEmergency,
        ambulance,
    };
};

const dispatchAmbulance = async (userId, ambulanceId) => {
    assertValidAmbulanceId(ambulanceId);

    const hospital = await getHospitalOrThrow(userId);
    const existing = await getHospitalAmbulanceOrThrow(
        hospital,
        ambulanceId
    );

    if (existing.status !== "ASSIGNED") {
        throw httpError(
            `Ambulance cannot be dispatched. Current status: ${existing.status}`,
            400
        );
    }

    const emergency = await Emergency.findById(
        existing.assignedEmergencyId
    );

    if (!emergency) {
        throw httpError("Assigned emergency request not found", 404);
    }

    if (emergency.status !== "AMBULANCE_ASSIGNED") {
        throw httpError(
            `Emergency cannot be dispatched in ${emergency.status} status`,
            400
        );
    }

    const ambulance = await Ambulance.findOneAndUpdate(
        {
            _id: existing._id,
            status: "ASSIGNED",
            assignedEmergencyId: emergency._id,
        },
        { $set: { status: "ON_TRIP" } },
        { returnDocument: "after" }
    );

    if (!ambulance) {
        throw httpError(
            "Ambulance changed before it could be dispatched",
            409
        );
    }

    const updatedEmergency = await Emergency.findOneAndUpdate(
        {
            _id: emergency._id,
            status: "AMBULANCE_ASSIGNED",
            ambulanceId: ambulance._id,
        },
        {
            $set: {
                status: "AMBULANCE_DISPATCHED",
                ambulanceDispatchedAt: new Date(),
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedEmergency) {
        // Put the ambulance back as it was: assigned, not on a trip.
        await Ambulance.updateOne(
            { _id: ambulance._id, status: "ON_TRIP" },
            { $set: { status: "ASSIGNED" } }
        );

        throw httpError("Emergency changed before dispatch", 409);
    }

    publishEmergencyUpdate(updatedEmergency);

    return {
        emergency: updatedEmergency,
        ambulance,
    };
};

const updateAmbulanceLocation = async (
    userId,
    ambulanceId,
    coordinates
) => {
    assertValidAmbulanceId(ambulanceId);

    if (!validateCoordinates(coordinates)) {
        throw httpError("Coordinates must be [longitude, latitude]", 400);
    }

    const hospital = await getHospitalOrThrow(userId);
    const existing = await getHospitalAmbulanceOrThrow(
        hospital,
        ambulanceId
    );

    const ambulance = await Ambulance.findOneAndUpdate(
        { _id: existing._id, status: "ON_TRIP" },
        {
            $set: {
                currentLocation: { type: "Point", coordinates },
            },
        },
        { returnDocument: "after" }
    );

    if (!ambulance) {
        throw httpError(
            `Location cannot be updated. Ambulance status: ${existing.status}`,
            400
        );
    }

    emitToRoom(
        `emergency:${ambulance.assignedEmergencyId}`,
        "ambulance:location",
        {
            emergencyId: ambulance.assignedEmergencyId,
            ambulanceId: ambulance._id,
            coordinates: ambulance.currentLocation.coordinates,
            updatedAt: ambulance.updatedAt,
        }
    );

    return ambulance;
};

// The status each step must come from, and the timestamp it records.
const STATUS_STEPS = {
    ARRIVING: { from: "AMBULANCE_DISPATCHED", timestamp: "arrivingAt" },
    PATIENT_PICKED_UP: { from: "ARRIVING", timestamp: "patientPickedUpAt" },
    HOSPITAL_ARRIVED: {
        from: "PATIENT_PICKED_UP",
        timestamp: "hospitalArrivedAt",
    },
    COMPLETED: { from: "HOSPITAL_ARRIVED", timestamp: "completedAt" },
};

const updateEmergencyStatus = async (
    userId,
    ambulanceId,
    status
) => {
    const step = STATUS_STEPS[status];

    if (!step) {
        throw httpError(
            "Invalid status. Allowed values: ARRIVING, PATIENT_PICKED_UP, HOSPITAL_ARRIVED, COMPLETED",
            400
        );
    }

    assertValidAmbulanceId(ambulanceId);

    const hospital = await getHospitalOrThrow(userId);
    const ambulance = await getHospitalAmbulanceOrThrow(
        hospital,
        ambulanceId
    );

    if (!ambulance.assignedEmergencyId) {
        throw httpError("Ambulance is not assigned to an emergency", 400);
    }

    const emergency = await Emergency.findById(
        ambulance.assignedEmergencyId
    );

    if (!emergency) {
        throw httpError("Assigned emergency request not found", 404);
    }

    if (
        !emergency.hospitalId ||
        !emergency.hospitalId.equals(hospital._id)
    ) {
        throw httpError(
            "This emergency was not accepted by your hospital",
            403
        );
    }

    const updatedEmergency = await Emergency.findOneAndUpdate(
        {
            _id: emergency._id,
            ambulanceId: ambulance._id,
            status: step.from,
        },
        {
            $set: {
                status,
                [step.timestamp]: new Date(),
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedEmergency) {
        throw httpError(
            `Invalid status transition from ${emergency.status} to ${status}`,
            400
        );
    }

    let updatedAmbulance = ambulance;

    if (status === "COMPLETED") {
        updatedAmbulance =
            (await releaseAmbulance(ambulance._id, emergency._id)) ||
            ambulance;
    }

    publishEmergencyUpdate(updatedEmergency);

    return {
        emergency: updatedEmergency,
        ambulance: updatedAmbulance,
    };
};

module.exports = {
    createAmbulance,
    getHospitalAmbulances,
    getAmbulanceById,
    assignAmbulanceToEmergency,
    dispatchAmbulance,
    updateAmbulanceLocation,
    updateEmergencyStatus,
};
