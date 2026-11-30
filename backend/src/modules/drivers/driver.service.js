// The ambulance driver's view: the one ambulance their login is linked to,
// and that ambulance's current emergency. Every lookup starts from the
// ambulance whose driverUserId is the caller, so a driver can never reach
// another ambulance or emergency.
const Ambulance = require("../ambulances/ambulance.model");
const Emergency = require("../emergencies/emergency.model");
const {
    setAmbulanceLocation,
    advanceEmergencyForAmbulance,
} = require("../ambulances/ambulance.service");
const { estimateEta, URBAN_SPEED_KMH } = require("../../utils/geo");

const HOSPITAL_FIELDS = "hospitalName phone address location";

const TIMESTAMP_FIELDS = [
    "hospitalAcceptedAt",
    "ambulanceAssignedAt",
    "ambulanceDispatchedAt",
    "arrivingAt",
    "patientPickedUpAt",
    "hospitalArrivedAt",
];

const ENDED = ["COMPLETED", "CANCELLED"];

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const getDriverAmbulanceOrThrow = async (userId) => {
    const ambulance = await Ambulance.findOne({ driverUserId: userId });

    if (!ambulance) {
        throw httpError(
            "No ambulance is linked to this driver account. Ask your hospital.",
            404
        );
    }

    return ambulance;
};

// Only what the crew needs to reach and hand over the patient.
const toJob = (emergency, ambulance) => {
    const patient = emergency.patientId || {};
    const user = patient.userId || {};
    const hospital = emergency.hospitalId || {};
    const contact = patient.emergencyContact || {};
    const eta = estimateEta({
        status: emergency.status,
        ambulanceLocation: ambulance.currentLocation,
        patientLocation: emergency.patientLocation,
        hospitalLocation: hospital.location,
    });

    const job = {
        _id: emergency._id,
        status: emergency.status,
        emergencyType: emergency.emergencyType,
        description: emergency.description || null,
        patientLocation: emergency.patientLocation,
        createdAt: emergency.createdAt,
        updatedAt: emergency.updatedAt,
        patient: {
            name: user.name || null,
            phone: user.phone || null,
            bloodGroup: patient.bloodGroup || null,
            allergies: patient.allergies || [],
            emergencyContact: {
                name: contact.name || null,
                relationship: contact.relationship || null,
                phone: contact.phone || null,
            },
        },
        hospital: {
            _id: hospital._id || null,
            hospitalName: hospital.hospitalName || null,
            phone: hospital.phone || null,
            address: hospital.address || null,
            location: hospital.location || null,
        },
        etaMinutes: eta.etaMinutes,
        etaTarget: eta.etaTarget,
        etaDistanceKm: eta.distanceKm,
        etaAssumedSpeedKmh: URBAN_SPEED_KMH,
    };

    for (const field of TIMESTAMP_FIELDS) {
        job[field] = emergency[field] ?? null;
    }

    return job;
};

const getAssignment = async (userId) => {
    const ambulance = await getDriverAmbulanceOrThrow(userId);
    await ambulance.populate("hospitalId", HOSPITAL_FIELDS);

    let job = null;

    if (ambulance.assignedEmergencyId) {
        const emergency = await Emergency.findOne({
            _id: ambulance.assignedEmergencyId,
            ambulanceId: ambulance._id,
        })
            .populate({
                path: "patientId",
                select: "userId bloodGroup allergies emergencyContact",
                populate: { path: "userId", select: "name phone" },
            })
            .populate("hospitalId", HOSPITAL_FIELDS);

        if (emergency && !ENDED.includes(emergency.status)) {
            job = toJob(emergency, ambulance);
        }
    }

    return {
        ambulance: {
            _id: ambulance._id,
            vehicleNumber: ambulance.vehicleNumber,
            status: ambulance.status,
            driverName: ambulance.driverName,
            currentLocation: ambulance.currentLocation,
            updatedAt: ambulance.updatedAt,
            hospital: ambulance.hospitalId
                ? {
                    _id: ambulance.hospitalId._id,
                    hospitalName: ambulance.hospitalId.hospitalName,
                    phone: ambulance.hospitalId.phone,
                }
                : null,
        },
        emergency: job,
    };
};

const updateLocation = async (userId, coordinates) => {
    const ambulance = await getDriverAmbulanceOrThrow(userId);
    const { location } = await setAmbulanceLocation(
        { _id: ambulance._id, driverUserId: ambulance.driverUserId },
        coordinates
    );

    return location;
};

const updateStatus = async (userId, status) => {
    const ambulance = await getDriverAmbulanceOrThrow(userId);
    const result = await advanceEmergencyForAmbulance(ambulance, status);

    return {
        emergencyId: result.emergency._id,
        status: result.emergency.status,
        ambulanceStatus: result.ambulance.status,
    };
};

module.exports = {
    getAssignment,
    updateLocation,
    updateStatus,
};
