// Helpers for the SOS screens. Coordinates are GeoJSON: [longitude, latitude].
// Text helpers take the caller's `t` (from useTranslation) and use fully
// qualified "emergency:" keys, so they work from any namespace.
import { formatNumber } from "../../../lib/format";

// A real fix is never exactly [0, 0]; that's the ambulance model's default.
export const hasCoordinates = (coordinates) =>
    Array.isArray(coordinates) &&
    coordinates.length === 2 &&
    coordinates.every(Number.isFinite) &&
    !(coordinates[0] === 0 && coordinates[1] === 0);

export const distanceKm = (a, b) => {
    if (!hasCoordinates(a) || !hasCoordinates(b)) return null;

    const [lon1, lat1] = a;
    const [lon2, lat2] = b;
    const rad = (deg) => (deg * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLon = rad(lon2 - lon1);
    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;

    return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

export const formatDistance = (km, t) => {
    if (km === null || km === undefined) return null;
    return km < 1
        ? t("emergency:distance.metersAway", { distance: formatNumber(Math.round(km * 1000)) })
        : t("emergency:distance.kmAway", {
              distance: formatNumber(km, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
          });
};

// The id of a field that may be populated ({ _id, ... }) or a raw id.
export const idOf = (value) => (value && typeof value === "object" ? value._id : value) || null;

export const EMERGENCY_TYPES = [
    { value: "MEDICAL", labelKey: "emergency:type.MEDICAL" },
    { value: "CARDIAC", labelKey: "emergency:type.CARDIAC" },
    { value: "BREATHING", labelKey: "emergency:type.BREATHING" },
    { value: "ACCIDENT", labelKey: "emergency:type.ACCIDENT" },
    { value: "UNCONSCIOUS", labelKey: "emergency:type.UNCONSCIOUS" },
    { value: "OTHER", labelKey: "emergency:type.OTHER" },
];

// Cancel reasons. `value` is what the server stores (and hospital staff
// read), kept unchanged; the patient sees the translated label.
export const DEFAULT_CANCEL_REASON = "Cancelled by patient";

export const CANCEL_REASONS = [
    { value: "I'm feeling better", labelKey: "emergency:cancel.reasons.feelingBetter" },
    { value: "Pressed SOS by mistake", labelKey: "emergency:cancel.reasons.mistake" },
    { value: "Going to hospital by my own transport", labelKey: "emergency:cancel.reasons.ownTransport" },
    { value: "Got help from someone else", labelKey: "emergency:cancel.reasons.otherHelp" },
];

const KNOWN_REASONS = [
    ...CANCEL_REASONS,
    { value: DEFAULT_CANCEL_REASON, labelKey: "emergency:cancel.reasons.byPatient" },
];

// A stored reason in the patient's language when it is one of ours.
const cancelReasonText = (reason, t) => {
    const known = KNOWN_REASONS.find((item) => item.value === reason);
    return known ? t(known.labelKey) : reason || "";
};

// Statuses after which the patient can no longer cancel (backend rule).
export const NON_CANCELLABLE = ["PATIENT_PICKED_UP", "HOSPITAL_ARRIVED", "COMPLETED", "CANCELLED"];

export const TERMINAL = ["COMPLETED", "CANCELLED"];

const STEP_FIELDS = [
    "status",
    "routingStatus",
    "cancellationReason",
    "updatedAt",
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

// Applies an `emergency:status` payload to a cached emergency, keeping the
// populated hospital / ambulance when they haven't changed.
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

// Plain-language headline for where the emergency stands.
export const statusHeadline = (emergency, t) => {
    const hospital = typeof emergency.hospitalId === "object" ? emergency.hospitalId?.hospitalName : null;
    // Separate sentences for a named / unnamed hospital (grammar differs).
    const named = (key) =>
        hospital ? t(`emergency:headline.${key}`, { hospital }) : t(`emergency:headline.${key}Unnamed`);

    switch (emergency.status) {
        case "REQUESTED":
            if (emergency.routingStatus === "NO_HOSPITAL_AVAILABLE") {
                return {
                    tone: "danger",
                    title: t("emergency:headline.noHospitalTitle"),
                    detail: t("emergency:headline.noHospitalDetail"),
                };
            }
            if (emergency.routingStatus === "AWAITING_HOSPITAL") {
                return {
                    tone: "warning",
                    title: named("alerting"),
                    detail: t("emergency:headline.alertingDetail"),
                };
            }
            return {
                tone: "warning",
                title: t("emergency:headline.findingTitle"),
                detail: t("emergency:headline.findingDetail"),
            };
        case "HOSPITAL_ACCEPTED":
            return { tone: "info", title: named("accepted"), detail: t("emergency:headline.acceptedDetail") };
        case "AMBULANCE_ASSIGNED":
            return {
                tone: "info",
                title: t("emergency:headline.assignedTitle"),
                detail: t("emergency:headline.assignedDetail"),
            };
        case "AMBULANCE_DISPATCHED":
            return {
                tone: "info",
                title: t("emergency:headline.dispatchedTitle"),
                detail: t("emergency:headline.dispatchedDetail"),
            };
        case "ARRIVING":
            return {
                tone: "success",
                title: t("emergency:headline.arrivingTitle"),
                detail: t("emergency:headline.arrivingDetail"),
            };
        case "PATIENT_PICKED_UP":
            return { tone: "success", title: named("pickedUp"), detail: t("emergency:headline.pickedUpDetail") };
        case "HOSPITAL_ARRIVED":
            return { tone: "success", title: named("arrived"), detail: t("emergency:headline.arrivedDetail") };
        case "COMPLETED":
            return {
                tone: "success",
                title: t("emergency:headline.completedTitle"),
                detail: t("emergency:headline.completedDetail"),
            };
        case "CANCELLED":
            return {
                tone: "info",
                title: t("emergency:headline.cancelledTitle"),
                detail: cancelReasonText(emergency.cancellationReason, t),
            };
        default:
            return { tone: "info", title: t("emergency:headline.inProgressTitle"), detail: "" };
    }
};
