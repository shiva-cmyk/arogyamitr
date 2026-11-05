const { emitToRoom } = require("../../config/socket");
const {
    emergencyIncoming,
    emergencyUpdated,
} = require("../notifications/notification.triggers");
const { notifyCaregiversOfEmergency } = require("../caregivers/caregiver.notifications");

const TIMESTAMP_FIELDS = [
    "createdAt",
    "hospitalAcceptedAt",
    "ambulanceAssignedAt",
    "ambulanceDispatchedAt",
    "arrivingAt",
    "patientPickedUpAt",
    "hospitalArrivedAt",
    "completedAt",
    "cancelledAt",
];

const idOf = (value) => value?._id ?? value ?? null;

// Status plus every step timestamp, so clients can update their timeline
// without refetching.
const toStatusPayload = (emergency) => {
    const payload = {
        emergencyId: emergency._id,
        status: emergency.status,
        routingStatus: emergency.routingStatus,
        hospitalId: idOf(emergency.hospitalId),
        ambulanceId: idOf(emergency.ambulanceId),
        cancellationReason: emergency.cancellationReason,
        offeredAt: emergency.offeredAt ?? null,
        offerExpiresAt: emergency.offerExpiresAt ?? null,
        updatedAt: emergency.updatedAt,
    };

    for (const field of TIMESTAMP_FIELDS) {
        payload[field] = emergency[field] ?? null;
    }

    return payload;
};

// Tells everyone following the emergency (patient and the hospital that has
// joined its room) and the routed hospital's inbox about a change.
const publishEmergencyUpdate = (emergency) => {
    const payload = toStatusPayload(emergency);

    emitToRoom(`emergency:${emergency._id}`, "emergency:status", payload);

    if (payload.hospitalId) {
        emitToRoom(`hospital:${payload.hospitalId}`, "emergency:status", payload);
    }

    // Stored notification for the patient (survives a closed app), and
    // for family caregivers with RECEIVE_SOS. Neither ever throws.
    return Promise.all([
        emergencyUpdated(emergency),
        notifyCaregiversOfEmergency(emergency),
    ]);
};

const notifyHospitalOfIncoming = (hospitalId, emergency) => {
    emitToRoom(`hospital:${hospitalId}`, "emergency:incoming", {
        emergencyId: emergency._id,
        emergencyType: emergency.emergencyType,
        description: emergency.description,
        patientLocation: emergency.patientLocation,
        createdAt: emergency.createdAt,
        offeredAt: emergency.offeredAt ?? null,
        offerExpiresAt: emergency.offerExpiresAt ?? null,
    });

    return emergencyIncoming(hospitalId, emergency);
};

const notifyHospitalOfWithdrawal = (hospitalId, emergencyId, reason) => {
    emitToRoom(`hospital:${hospitalId}`, "emergency:withdrawn", {
        emergencyId,
        reason,
    });
};

module.exports = {
    publishEmergencyUpdate,
    notifyHospitalOfIncoming,
    notifyHospitalOfWithdrawal,
};
