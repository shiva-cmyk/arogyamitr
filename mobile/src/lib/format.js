// Dates and times in Indian English (e.g. "5 Nov, 2:30 pm").
const LOCALE = "en-IN";

const valid = (value) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
};

export const formatDate = (value) =>
    valid(value)?.toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" }) || "—";

export const formatTime = (value) =>
    valid(value)?.toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit" }) || "—";

export const formatDateTime = (value) => {
    const date = valid(value);
    if (!date) return "—";
    return `${date.toLocaleDateString(LOCALE, { day: "numeric", month: "short" })}, ${formatTime(date)}`;
};

// "just now", "5 min ago", "3 h ago", else the date.
export const formatRelative = (value, now = Date.now()) => {
    const date = valid(value);
    if (!date) return "never";
    const minutes = Math.round((now - date.getTime()) / 60000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
    return formatDateTime(date);
};

export const humanize = (value) =>
    String(value || "")
        .toLowerCase()
        .replace(/_/g, " ")
        .replace(/^./, (c) => c.toUpperCase());

export const doctorName = (doctor) => {
    const name = doctor?.userId?.name;
    return name ? `Dr. ${name.replace(/^dr\.?\s*/i, "")}` : "Doctor";
};

// Reading text for a summary "latest" entry.
export const formatReading = (type, latest, unit) => {
    if (!latest) return "—";
    if (type === "BLOOD_PRESSURE") return `${latest.systolic}/${latest.diastolic} ${unit}`;
    if (type === "SLEEP") {
        const minutes = Math.round(latest.value);
        return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
    }
    if (type === "STEPS") return `${Math.round(latest.value).toLocaleString(LOCALE)} steps`;
    return `${latest.value} ${unit}`;
};
