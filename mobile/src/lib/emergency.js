// SOS helpers, kept in step with frontend/src/pages/patient/emergency/
// emergencyUtils.js. Coordinates are GeoJSON: [longitude, latitude].

// A real fix is never exactly [0, 0]; that's the ambulance model's default.
export const hasCoordinates = (coordinates) =>
    Array.isArray(coordinates) &&
    coordinates.length === 2 &&
    coordinates.every(Number.isFinite) &&
    !(coordinates[0] === 0 && coordinates[1] === 0);

export const idOf = (value) => (value && typeof value === "object" ? value._id : value) || null;

export const EMERGENCY_TYPES = [
    { value: "MEDICAL", label: "Medical emergency" },
    { value: "CARDIAC", label: "Chest pain / heart" },
    { value: "BREATHING", label: "Breathing difficulty" },
    { value: "ACCIDENT", label: "Accident / injury" },
    { value: "UNCONSCIOUS", label: "Unconscious / fainted" },
    { value: "OTHER", label: "Something else" },
];

export const ACTIVE_STATUSES = [
    "REQUESTED",
    "HOSPITAL_ACCEPTED",
    "AMBULANCE_ASSIGNED",
    "AMBULANCE_DISPATCHED",
    "ARRIVING",
    "PATIENT_PICKED_UP",
    "HOSPITAL_ARRIVED",
];

// Statuses after which the patient can no longer cancel (backend rule).
export const NON_CANCELLABLE = ["PATIENT_PICKED_UP", "HOSPITAL_ARRIVED", "COMPLETED", "CANCELLED"];
export const TERMINAL = ["COMPLETED", "CANCELLED"];

export const findActiveEmergency = (emergencies) =>
    (emergencies || []).find((item) => ACTIVE_STATUSES.includes(item.status)) || null;

export const TIMELINE_STEPS = [
    { status: "REQUESTED", label: "SOS sent", timestamp: "createdAt" },
    { status: "HOSPITAL_ACCEPTED", label: "Hospital accepted", timestamp: "hospitalAcceptedAt" },
    { status: "AMBULANCE_ASSIGNED", label: "Ambulance assigned", timestamp: "ambulanceAssignedAt" },
    { status: "AMBULANCE_DISPATCHED", label: "Ambulance on the way", timestamp: "ambulanceDispatchedAt" },
    { status: "ARRIVING", label: "Ambulance arriving", timestamp: "arrivingAt" },
    { status: "PATIENT_PICKED_UP", label: "Picked up", timestamp: "patientPickedUpAt" },
    { status: "HOSPITAL_ARRIVED", label: "Reached hospital", timestamp: "hospitalArrivedAt" },
    { status: "COMPLETED", label: "Completed", timestamp: "completedAt" },
];

const STEP_FIELDS = ["status", "routingStatus", "cancellationReason", "updatedAt", ...TIMELINE_STEPS.map((s) => s.timestamp), "cancelledAt"];

// Applies an `emergency:status` socket payload, keeping the populated
// hospital / ambulance when they haven't changed.
export const applyStatusPayload = (emergency, payload) => {
    const next = { ...emergency };

    STEP_FIELDS.forEach((field) => {
        if (payload[field] !== undefined) next[field] = payload[field];
    });

    if (payload.hospitalId !== undefined && idOf(emergency.hospitalId) !== idOf(payload.hospitalId)) {
        next.hospitalId = payload.hospitalId;
    }
    if (payload.ambulanceId !== undefined && idOf(emergency.ambulanceId) !== idOf(payload.ambulanceId)) {
        next.ambulanceId = payload.ambulanceId;
    }

    return next;
};

// Straight-line distance in km between two [lng, lat] points.
export const distanceKm = (a, b) => {
    if (!hasCoordinates(a) || !hasCoordinates(b)) return null;
    const [lon1, lat1] = a;
    const [lon2, lat2] = b;
    const rad = (deg) => (deg * Math.PI) / 180;
    const h =
        Math.sin(rad(lat2 - lat1) / 2) ** 2 +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

// Rough ETA text. Uses the server's ETA if it ever sends one; otherwise
// estimates from distance at city ambulance speed (~25 km/h).
export const etaText = (emergency, ambulanceCoordinates) => {
    const etaMinutes = emergency?.etaMinutes ?? emergency?.eta?.minutes;
    if (Number.isFinite(etaMinutes)) return `About ${Math.max(1, Math.round(etaMinutes))} min away`;

    if (!["AMBULANCE_DISPATCHED", "ARRIVING"].includes(emergency?.status)) return null;
    const km = distanceKm(ambulanceCoordinates, emergency?.patientLocation?.coordinates);
    if (km === null) return null;
    const distance = km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
    const minutes = Math.max(1, Math.round((km / 25) * 60));
    return `${distance} away · roughly ${minutes} min (estimate)`;
};

export const statusHeadline = (emergency) => {
    const hospital = typeof emergency.hospitalId === "object" ? emergency.hospitalId?.hospitalName : null;
    const theHospital = hospital || "the hospital";

    switch (emergency.status) {
        case "REQUESTED":
            if (emergency.routingStatus === "NO_HOSPITAL_AVAILABLE") {
                return { tone: "danger", title: "No nearby hospital could take your SOS", detail: "Call 108 or 112 now." };
            }
            if (emergency.routingStatus === "AWAITING_HOSPITAL") {
                return {
                    tone: "warning",
                    title: `Alerting ${theHospital}…`,
                    detail: "Waiting for them to accept. If no one responds, we'll try the next nearest hospital.",
                };
            }
            return { tone: "warning", title: "SOS received, finding a hospital…", detail: "If this takes more than a minute, call 108 or 112." };
        case "HOSPITAL_ACCEPTED":
            return { tone: "info", title: `${hospital || "A hospital"} has accepted`, detail: "They're arranging an ambulance for you now." };
        case "AMBULANCE_ASSIGNED":
            return { tone: "info", title: "An ambulance has been assigned", detail: "It will set off shortly." };
        case "AMBULANCE_DISPATCHED":
            return { tone: "info", title: "The ambulance is on its way", detail: "Stay where you are if it's safe. Keep your phone nearby." };
        case "ARRIVING":
            return { tone: "success", title: "The ambulance is almost there", detail: "Be ready to meet the crew, or ask someone to guide them to you." };
        case "PATIENT_PICKED_UP":
            return { tone: "success", title: `On the way to ${theHospital}`, detail: "The ambulance crew is with you." };
        case "HOSPITAL_ARRIVED":
            return { tone: "success", title: `Arrived at ${theHospital}`, detail: "The hospital team is taking over your care." };
        case "COMPLETED":
            return { tone: "success", title: "Emergency completed", detail: "We hope you're feeling better." };
        case "CANCELLED":
            return { tone: "info", title: "Emergency cancelled", detail: emergency.cancellationReason || "" };
        default:
            return { tone: "info", title: "Emergency in progress", detail: "" };
    }
};
