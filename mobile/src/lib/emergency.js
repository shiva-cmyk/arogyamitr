// SOS helpers, kept in step with frontend/src/pages/patient/emergency/
// emergencyUtils.js. Coordinates are GeoJSON: [longitude, latitude].
// Patient-facing text comes from the "sos" namespace in the active language.
import i18n from "../i18n";
import { formatDecimal, formatInteger } from "./format";

const translate = (...args) => i18n.t(...args);

// A real fix is never exactly [0, 0]; that's the ambulance model's default.
export const hasCoordinates = (coordinates) =>
    Array.isArray(coordinates) &&
    coordinates.length === 2 &&
    coordinates.every(Number.isFinite) &&
    !(coordinates[0] === 0 && coordinates[1] === 0);

export const idOf = (value) => (value && typeof value === "object" ? value._id : value) || null;

// Labels: sos:type.<value>.
export const EMERGENCY_TYPES = ["MEDICAL", "CARDIAC", "BREATHING", "ACCIDENT", "UNCONSCIOUS", "OTHER"];

// The reason sent to the server stays in English (hospital staff read it,
// same as the web app); the patient sees labelKey in their language.
export const DEFAULT_CANCEL_REASON = "Cancelled by patient";
export const CANCEL_REASONS = [
    { value: "I'm feeling better", labelKey: "sos:cancel.reasons.feelingBetter" },
    { value: "Pressed SOS by mistake", labelKey: "sos:cancel.reasons.mistake" },
    { value: "Going to hospital by my own transport", labelKey: "sos:cancel.reasons.ownTransport" },
    { value: "Got help from someone else", labelKey: "sos:cancel.reasons.otherHelp" },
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

// Labels: sos:timeline.steps.<status>.
export const TIMELINE_STEPS = [
    { status: "REQUESTED", timestamp: "createdAt" },
    { status: "HOSPITAL_ACCEPTED", timestamp: "hospitalAcceptedAt" },
    { status: "AMBULANCE_ASSIGNED", timestamp: "ambulanceAssignedAt" },
    { status: "AMBULANCE_DISPATCHED", timestamp: "ambulanceDispatchedAt" },
    { status: "ARRIVING", timestamp: "arrivingAt" },
    { status: "PATIENT_PICKED_UP", timestamp: "patientPickedUpAt" },
    { status: "HOSPITAL_ARRIVED", timestamp: "hospitalArrivedAt" },
    { status: "COMPLETED", timestamp: "completedAt" },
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
export const etaText = (emergency, ambulanceCoordinates, t = translate) => {
    const etaMinutes = emergency?.etaMinutes ?? emergency?.eta?.minutes;
    if (Number.isFinite(etaMinutes)) return t("sos:eta.server", { count: Math.max(1, Math.round(etaMinutes)) });

    if (!["AMBULANCE_DISPATCHED", "ARRIVING"].includes(emergency?.status)) return null;
    const km = distanceKm(ambulanceCoordinates, emergency?.patientLocation?.coordinates);
    if (km === null) return null;
    const distance =
        km < 1
            ? t("sos:eta.meters", { value: formatInteger(Math.round(km * 1000)) })
            : t("sos:eta.km", { value: formatDecimal(Math.round(km * 10) / 10) });
    const minutes = Math.max(1, Math.round((km / 25) * 60));
    return t("sos:eta.estimate", { count: minutes, distance });
};

// The patient-chosen cancel reason in their language (the server stores
// the English text); anything else is shown as stored.
export const cancelReasonText = (reason, t = translate) => {
    if (!reason) return "";
    if (reason === DEFAULT_CANCEL_REASON) return t("sos:cancel.reasons.byPatient");
    const known = CANCEL_REASONS.find((item) => item.value === reason);
    return known ? t(known.labelKey) : reason;
};

// Headline for the live tracking banner: { tone, title, detail }.
export const statusHeadline = (emergency, t = translate) => {
    const hospital = typeof emergency.hospitalId === "object" ? emergency.hospitalId?.hospitalName : null;
    const named = (key, unnamedKey) => (hospital ? t(key, { hospital }) : t(unnamedKey));

    switch (emergency.status) {
        case "REQUESTED":
            if (emergency.routingStatus === "NO_HOSPITAL_AVAILABLE") {
                return { tone: "danger", title: t("sos:headline.noHospitalTitle"), detail: t("sos:headline.noHospitalDetail") };
            }
            if (emergency.routingStatus === "AWAITING_HOSPITAL") {
                return {
                    tone: "warning",
                    title: named("sos:headline.alerting", "sos:headline.alertingUnnamed"),
                    detail: t("sos:headline.alertingDetail"),
                };
            }
            return { tone: "warning", title: t("sos:headline.findingTitle"), detail: t("sos:headline.findingDetail") };
        case "HOSPITAL_ACCEPTED":
            return {
                tone: "info",
                title: named("sos:headline.accepted", "sos:headline.acceptedUnnamed"),
                detail: t("sos:headline.acceptedDetail"),
            };
        case "AMBULANCE_ASSIGNED":
            return { tone: "info", title: t("sos:headline.assignedTitle"), detail: t("sos:headline.assignedDetail") };
        case "AMBULANCE_DISPATCHED":
            return { tone: "info", title: t("sos:headline.dispatchedTitle"), detail: t("sos:headline.dispatchedDetail") };
        case "ARRIVING":
            return { tone: "success", title: t("sos:headline.arrivingTitle"), detail: t("sos:headline.arrivingDetail") };
        case "PATIENT_PICKED_UP":
            return {
                tone: "success",
                title: named("sos:headline.pickedUp", "sos:headline.pickedUpUnnamed"),
                detail: t("sos:headline.pickedUpDetail"),
            };
        case "HOSPITAL_ARRIVED":
            return {
                tone: "success",
                title: named("sos:headline.arrived", "sos:headline.arrivedUnnamed"),
                detail: t("sos:headline.arrivedDetail"),
            };
        case "COMPLETED":
            return { tone: "success", title: t("sos:headline.completedTitle"), detail: t("sos:headline.completedDetail") };
        case "CANCELLED":
            return { tone: "info", title: t("sos:headline.cancelledTitle"), detail: cancelReasonText(emergency.cancellationReason, t) };
        default:
            return { tone: "info", title: t("sos:headline.inProgressTitle"), detail: "" };
    }
};
