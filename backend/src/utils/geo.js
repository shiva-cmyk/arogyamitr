// Distance and ETA helpers. Coordinates are GeoJSON order: [lng, lat].

const EARTH_RADIUS_KM = 6371;

// Assumed average ambulance speed in Indian city traffic. The ETA is a
// straight-line estimate, not a routed one, and is always labelled as such.
const URBAN_SPEED_KMH = 30;

const isRealPoint = (coordinates) =>
    Array.isArray(coordinates) &&
    coordinates.length === 2 &&
    coordinates.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    // [0, 0] is the schema default, not a real fix.
    !(coordinates[0] === 0 && coordinates[1] === 0);

const haversineKm = (from, to) => {
    if (!isRealPoint(from) || !isRealPoint(to)) {
        return null;
    }

    const rad = (deg) => (deg * Math.PI) / 180;
    const [lng1, lat1] = from;
    const [lng2, lat2] = to;
    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;

    return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

// Whole minutes, never less than 1 while the trip is still under way.
const etaMinutesFor = (distanceKm, speedKmh = URBAN_SPEED_KMH) => {
    if (distanceKm === null || distanceKm === undefined) {
        return null;
    }

    return Math.max(1, Math.ceil((distanceKm / speedKmh) * 60));
};

const pointOf = (location) => location?.coordinates ?? location ?? null;

// Where the ambulance is heading at each stage of the trip.
const ETA_TARGET_BY_STATUS = {
    AMBULANCE_ASSIGNED: "PATIENT",
    AMBULANCE_DISPATCHED: "PATIENT",
    ARRIVING: "PATIENT",
    PATIENT_PICKED_UP: "HOSPITAL",
};

// { etaMinutes, etaTarget, distanceKm } for an emergency, or nulls when
// there is nothing to estimate (no ambulance fix, trip over, ...).
const estimateEta = ({ status, ambulanceLocation, patientLocation, hospitalLocation }) => {
    const none = { etaMinutes: null, etaTarget: null, distanceKm: null };
    const target = ETA_TARGET_BY_STATUS[status];

    if (!target) {
        return none;
    }

    const destination =
        target === "PATIENT" ? pointOf(patientLocation) : pointOf(hospitalLocation);
    const distanceKm = haversineKm(pointOf(ambulanceLocation), destination);

    if (distanceKm === null) {
        return none;
    }

    return {
        etaMinutes: etaMinutesFor(distanceKm),
        etaTarget: target,
        distanceKm: Math.round(distanceKm * 10) / 10,
    };
};

module.exports = {
    URBAN_SPEED_KMH,
    isRealPoint,
    haversineKm,
    etaMinutesFor,
    estimateEta,
};
