// Display helpers in the patient's language. Dates and numbers use Intl
// with en-IN / hi-IN / te-IN: Latin digits, Indian grouping (12,34,567),
// day-month order and the phone's time zone (e.g. "5 Nov, 2:30 pm").
import i18n, { activeLocale } from "../i18n";

const t = (...args) => i18n.t(...args);
const cache = new Map();

// Builds (and caches) an Intl formatter for the active language. Asks for
// Latin digits explicitly; falls back to plain en-IN if the engine refuses.
const formatter = (Kind, kind, options) => {
    const locale = activeLocale();
    const key = `${kind}:${locale}`;
    if (!cache.has(key)) {
        let instance;
        try {
            instance = new Kind(`${locale}-u-nu-latn`, options);
        } catch {
            try {
                instance = new Kind(locale, options);
            } catch {
                instance = new Kind("en-IN", options);
            }
        }
        cache.set(key, instance);
    }
    return cache.get(key);
};

const valid = (value) => {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
};

const dateFormat = () =>
    formatter(Intl.DateTimeFormat, "date", { day: "numeric", month: "short", year: "numeric" });
const timeFormat = () => formatter(Intl.DateTimeFormat, "time", { hour: "numeric", minute: "2-digit" });
const dateTimeFormat = () =>
    formatter(Intl.DateTimeFormat, "dateTime", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const weekdayLong = () =>
    formatter(Intl.DateTimeFormat, "weekdayLong", { weekday: "long", day: "numeric", month: "short" });
const weekdayNarrow = () => formatter(Intl.DateTimeFormat, "weekdayNarrow", { weekday: "narrow" });
const integerFormat = () => formatter(Intl.NumberFormat, "integer", { maximumFractionDigits: 0 });
const decimalFormat = () => formatter(Intl.NumberFormat, "decimal", { maximumFractionDigits: 1 });

export const formatDate = (value) => {
    const date = valid(value);
    return date ? dateFormat().format(date) : "—";
};

export const formatTime = (value) => {
    const date = valid(value);
    return date ? timeFormat().format(date) : "—";
};

export const formatDateTime = (value) => {
    const date = valid(value);
    return date ? dateTimeFormat().format(date) : "—";
};

// "Monday, 3 Nov" (screen readers) and "M" (chart axis).
export const formatWeekday = (value, style = "long") => {
    const date = valid(value);
    if (!date) return "";
    return (style === "narrow" ? weekdayNarrow() : weekdayLong()).format(date);
};

export const formatInteger = (value) => (Number.isFinite(value) ? integerFormat().format(value) : "—");
export const formatDecimal = (value) => (Number.isFinite(value) ? decimalFormat().format(value) : "—");

// "just now", "5 min ago", "3 h ago", else the date.
export const formatRelative = (value, now = Date.now()) => {
    const date = valid(value);
    if (!date) return t("common:time.never");
    const minutes = Math.round((now - date.getTime()) / 60000);
    if (minutes < 1) return t("common:time.justNow");
    if (minutes < 60) return t("common:time.minutesAgo", { count: minutes });
    if (minutes < 24 * 60) return t("common:time.hoursAgo", { count: Math.round(minutes / 60) });
    return formatDateTime(date);
};

export const humanize = (value) =>
    String(value || "")
        .toLowerCase()
        .replace(/_/g, " ")
        .replace(/^./, (c) => c.toUpperCase());

// A status from the server in the patient's language (unknown ones are
// shown humanised rather than as a raw key).
export const statusLabel = (status) =>
    status ? t(`common:status.${status}`, { defaultValue: humanize(status) }) : "";

export const vitalLabel = (type) => t(`common:vital.${type}`, { defaultValue: humanize(type) });

export const doctorName = (doctor) => {
    const name = doctor?.userId?.name;
    return name ? t("common:doctor.name", { name: name.replace(/^dr\.?\s*/i, "") }) : t("common:doctor.fallback");
};

// Reading text for a summary "latest" entry. Units stay as symbols
// (bpm, mmHg, %, °C, kg, mg/dL) in every language.
export const formatReading = (type, latest, unit) => {
    if (!latest) return "—";
    if (type === "BLOOD_PRESSURE") {
        return t("common:units.bloodPressure", { systolic: latest.systolic, diastolic: latest.diastolic, unit });
    }
    if (type === "SLEEP") {
        const minutes = Math.round(latest.value);
        return t("common:units.hoursMinutes", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
    }
    if (type === "STEPS") {
        const count = Math.round(latest.value);
        return t("common:units.steps", { count, value: formatInteger(count) });
    }
    return t("common:units.valueUnit", { value: formatDecimal(latest.value), unit });
};
