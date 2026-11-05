const Emergency = require("./emergency.model");
const Patient = require("../patients/patient.model");
const Hospital = require("../hospitals/hospital.model");
const Ambulance = require("../ambulances/ambulance.model");
const {
    validateCreateEmergency,
    validateObjectId,
} = require("./emergency.validation");
const {
    publishEmergencyUpdate,
    notifyHospitalOfIncoming,
    notifyHospitalOfWithdrawal,
} = require("./emergency.events");

const SEARCH_RADIUS_METERS = 10000;

const NON_CANCELLABLE_STATUSES = [
    "COMPLETED",
    "CANCELLED",
    "PATIENT_PICKED_UP",
    "HOSPITAL_ARRIVED",
];

// Statuses a hospital is actively handling after accepting.
const HOSPITAL_ACTIVE_STATUSES = [
    "HOSPITAL_ACCEPTED",
    "AMBULANCE_ASSIGNED",
    "AMBULANCE_DISPATCHED",
    "ARRIVING",
    "PATIENT_PICKED_UP",
    "HOSPITAL_ARRIVED",
];

// What a patient needs to know about the hospital handling their SOS.
const HOSPITAL_PUBLIC_FIELDS =
    "hospitalName hospitalType phone address location emergencyAvailable";

const AMBULANCE_FIELDS =
    "hospitalId vehicleNumber driverName driverPhone status currentLocation assignedEmergencyId createdAt updatedAt";

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const assertValidEmergencyId = (emergencyId) => {
    if (!validateObjectId(emergencyId)) {
        throw httpError(
            "Invalid emergencyId. Expected MongoDB ObjectId.",
            400
        );
    }
};

const getPatientOrThrow = async (userId) => {
    const patient = await Patient.findOne({ userId });

    if (!patient) {
        throw httpError("Patient profile not found", 404);
    }

    return patient;
};

const getHospitalOrThrow = async (userId) => {
    const hospital = await Hospital.findOne({ userId });

    if (!hospital) {
        throw httpError("Hospital profile not found", 404);
    }

    return hospital;
};

const getPatientEmergencyOrThrow = async (patient, emergencyId) => {
    const emergency = await Emergency.findOne({
        _id: emergencyId,
        patientId: patient._id,
    });

    if (!emergency) {
        throw httpError("Emergency request not found", 404);
    }

    return emergency;
};

// Nearest verified, emergency-enabled hospitals that have not declined
// this SOS. Unverified hospitals never receive patients' emergencies.
const nearbyHospitalQuery = (emergency, maxDistance) => {
    const [longitude, latitude] = emergency.patientLocation.coordinates;

    return Hospital.find({
        emergencyAvailable: true,
        isVerified: true,
        _id: { $nin: emergency.rejectedHospitalIds || [] },
        location: {
            $near: {
                $geometry: {
                    type: "Point",
                    coordinates: [longitude, latitude],
                },
                $maxDistance: maxDistance,
            },
        },
    });
};

// Offers a REQUESTED emergency to a hospital (or records that none is
// available) and notifies everyone involved. The status guard makes this a
// no-op if the emergency was accepted or cancelled in the meantime.
const offerToHospital = async (emergency, hospital) => {
    const previousHospitalId = emergency.hospitalId;

    const updated = await Emergency.findOneAndUpdate(
        { _id: emergency._id, status: "REQUESTED" },
        {
            $set: {
                hospitalId: hospital ? hospital._id : null,
                routingStatus: hospital
                    ? "AWAITING_HOSPITAL"
                    : "NO_HOSPITAL_AVAILABLE",
            },
        },
        { returnDocument: "after" }
    );

    if (!updated) {
        throw httpError(
            "Emergency is no longer awaiting a hospital",
            409
        );
    }

    if (
        previousHospitalId &&
        (!hospital || !previousHospitalId.equals(hospital._id))
    ) {
        notifyHospitalOfWithdrawal(
            previousHospitalId,
            updated._id,
            "Routed to another hospital"
        );
    }

    if (hospital) {
        await notifyHospitalOfIncoming(hospital._id, updated);
    }

    await publishEmergencyUpdate(updated);

    return updated;
};

const routeToNearestHospital = async (emergency) => {
    const hospital = await nearbyHospitalQuery(
        emergency,
        SEARCH_RADIUS_METERS
    ).findOne();

    return offerToHospital(emergency, hospital);
};

// raisedByUserId: the guardian, when raised for a dependant (actingFor).
const createEmergency = async (userId, data, { raisedByUserId = null } = {}) => {
    const errors = validateCreateEmergency(data);

    if (Object.keys(errors).length > 0) {
        const error = httpError("Invalid emergency request", 400);
        error.details = errors;
        throw error;
    }

    const patient = await getPatientOrThrow(userId);

    const emergency = await Emergency.create({
        patientId: patient._id,
        patientLocation: {
            type: "Point",
            coordinates: data.patientLocation.coordinates,
        },
        emergencyType: data.emergencyType || "MEDICAL",
        description: data.description || undefined,
        raisedBy: raisedByUserId,
    });

    // Route immediately so a hospital is alerted without further taps.
    // The SOS itself is already saved, so a routing failure must not lose
    // it: the patient can still pick a hospital or retry.
    try {
        return await routeToNearestHospital(emergency);
    } catch (error) {
        console.error(
            `Routing emergency ${emergency._id} failed:`,
            error.message
        );

        return emergency;
    }
};

const getMyEmergencies = async (userId) => {
    const patient = await getPatientOrThrow(userId);

    return Emergency.find({
        patientId: patient._id,
    })
        .populate("hospitalId", HOSPITAL_PUBLIC_FIELDS)
        .populate("ambulanceId", AMBULANCE_FIELDS)
        .populate("raisedBy", "name")
        .sort({ createdAt: -1 });
};

const getEmergencyById = async (userId, emergencyId) => {
    assertValidEmergencyId(emergencyId);

    const patient = await getPatientOrThrow(userId);

    const emergency = await Emergency.findOne({
        _id: emergencyId,
        patientId: patient._id,
    })
        .populate("hospitalId", HOSPITAL_PUBLIC_FIELDS)
        .populate("ambulanceId", AMBULANCE_FIELDS);

    if (!emergency) {
        throw httpError("Emergency request not found", 404);
    }

    return emergency;
};

const cancelEmergency = async (userId, emergencyId, reason) => {
    assertValidEmergencyId(emergencyId);

    const patient = await getPatientOrThrow(userId);

    const emergency = await Emergency.findOneAndUpdate(
        {
            _id: emergencyId,
            patientId: patient._id,
            status: { $nin: NON_CANCELLABLE_STATUSES },
        },
        {
            $set: {
                status: "CANCELLED",
                cancelledAt: new Date(),
                cancellationReason: reason || "Cancelled by patient",
            },
        },
        { returnDocument: "after" }
    );

    if (!emergency) {
        const existing = await getPatientEmergencyOrThrow(
            patient,
            emergencyId
        );

        throw httpError(
            `Emergency cannot be cancelled in ${existing.status} status`,
            400
        );
    }

    // Release the ambulance so the hospital can send it elsewhere.
    if (emergency.ambulanceId) {
        await Ambulance.updateOne(
            {
                _id: emergency.ambulanceId,
                assignedEmergencyId: emergency._id,
            },
            {
                $set: {
                    status: "AVAILABLE",
                    assignedEmergencyId: null,
                },
            }
        );
    }

    await publishEmergencyUpdate(emergency);

    return emergency;
};

const findNearbyHospitals = async (
    userId,
    emergencyId,
    maxDistance = SEARCH_RADIUS_METERS
) => {
    assertValidEmergencyId(emergencyId);

    const patient = await getPatientOrThrow(userId);
    const emergency = await getPatientEmergencyOrThrow(patient, emergencyId);

    return nearbyHospitalQuery(emergency, maxDistance)
        .select(HOSPITAL_PUBLIC_FIELDS)
        .limit(10);
};

const sendToNearbyHospital = async (
    userId,
    emergencyId,
    maxDistance = SEARCH_RADIUS_METERS
) => {
    assertValidEmergencyId(emergencyId);

    const patient = await getPatientOrThrow(userId);
    const emergency = await getPatientEmergencyOrThrow(patient, emergencyId);

    if (emergency.status !== "REQUESTED") {
        throw httpError(
            `Nearby hospital cannot be selected in ${emergency.status} status`,
            400
        );
    }

    const hospital = await nearbyHospitalQuery(
        emergency,
        maxDistance
    ).findOne();

    if (!hospital) {
        throw httpError("No emergency-enabled hospital found nearby", 404);
    }

    const updated = await offerToHospital(emergency, hospital);

    return {
        emergency: updated,
        hospital,
    };
};

const selectHospital = async (userId, emergencyId, hospitalId) => {
    assertValidEmergencyId(emergencyId);

    if (!validateObjectId(hospitalId)) {
        throw httpError(
            "Invalid hospitalId. Expected MongoDB ObjectId.",
            400
        );
    }

    const patient = await getPatientOrThrow(userId);
    const emergency = await getPatientEmergencyOrThrow(patient, emergencyId);

    if (emergency.status !== "REQUESTED") {
        throw httpError(
            `Hospital cannot be selected in ${emergency.status} status`,
            400
        );
    }

    const hospital = await Hospital.findOne({
        _id: hospitalId,
        emergencyAvailable: true,
        isVerified: true,
    });

    if (!hospital) {
        throw httpError(
            "Hospital not found or emergency service is unavailable",
            404
        );
    }

    if (
        (emergency.rejectedHospitalIds || []).some((id) =>
            id.equals(hospital._id)
        )
    ) {
        throw httpError(
            "This hospital has already declined the emergency",
            400
        );
    }

    const nearbyHospital = await nearbyHospitalQuery(
        emergency,
        SEARCH_RADIUS_METERS
    ).findOne({ _id: hospital._id });

    if (!nearbyHospital) {
        throw httpError(
            "Selected hospital is not within the emergency service area",
            400
        );
    }

    return offerToHospital(emergency, hospital);
};

const respondToEmergency = async (userId, emergencyId, action) => {
    assertValidEmergencyId(emergencyId);

    if (!["ACCEPT", "REJECT"].includes(action)) {
        throw httpError("Invalid action. Use ACCEPT or REJECT.", 400);
    }

    const hospital = await getHospitalOrThrow(userId);

    // Only the hospital the SOS is currently offered to may answer it, and
    // only while it is still waiting. Concurrent answers can't both win.
    const offeredToThisHospital = {
        _id: emergencyId,
        status: "REQUESTED",
        hospitalId: hospital._id,
    };

    const emergency =
        action === "ACCEPT"
            ? await Emergency.findOneAndUpdate(
                offeredToThisHospital,
                {
                    $set: {
                        status: "HOSPITAL_ACCEPTED",
                        routingStatus: "ACCEPTED",
                        hospitalAcceptedAt: new Date(),
                    },
                },
                { returnDocument: "after" }
            )
            : await Emergency.findOneAndUpdate(
                offeredToThisHospital,
                {
                    $addToSet: { rejectedHospitalIds: hospital._id },
                    $set: { hospitalId: null },
                },
                { returnDocument: "after" }
            );

    if (!emergency) {
        const existing = await Emergency.findById(emergencyId);

        if (!existing) {
            throw httpError("Emergency request not found", 404);
        }

        if (
            !existing.hospitalId ||
            !existing.hospitalId.equals(hospital._id)
        ) {
            throw httpError(
                "This emergency is not assigned to your hospital",
                403
            );
        }

        throw httpError(
            `Emergency cannot be responded to in ${existing.status} status`,
            409
        );
    }

    if (action === "ACCEPT") {
        publishEmergencyUpdate(emergency);
        return emergency;
    }

    // A rejection passes the SOS to the next nearest hospital. If none is
    // left, the emergency stays open and is flagged so the patient is told
    // to use 108/112, rather than being silently cancelled.
    return routeToNearestHospital(emergency);
};

// Hospital inbox: SOS requests waiting for this hospital's answer, and the
// emergencies it has accepted and is still handling.
const getHospitalEmergencies = async (userId) => {
    const hospital = await getHospitalOrThrow(userId);

    // What an emergency team needs before the patient arrives.
    const patientFields = {
        path: "patientId",
        select:
            "userId dateOfBirth gender bloodGroup allergies medicalHistory emergencyContact",
        populate: { path: "userId", select: "name phone" },
    };

    const [incoming, active] = await Promise.all([
        Emergency.find({
            hospitalId: hospital._id,
            status: "REQUESTED",
        })
            .populate(patientFields)
            .populate("raisedBy", "name phone")
            .sort({ createdAt: 1 }),
        Emergency.find({
            hospitalId: hospital._id,
            status: { $in: HOSPITAL_ACTIVE_STATUSES },
        })
            .populate(patientFields)
            .populate("raisedBy", "name phone")
            .populate("ambulanceId", AMBULANCE_FIELDS)
            .sort({ createdAt: 1 }),
    ]);

    return {
        incoming,
        active,
    };
};

module.exports = {
    createEmergency,
    getMyEmergencies,
    getEmergencyById,
    cancelEmergency,
    findNearbyHospitals,
    selectHospital,
    sendToNearbyHospital,
    respondToEmergency,
    getHospitalEmergencies,
};
