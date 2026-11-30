// Display helpers. Dates show in the user's local time zone.
import i18n, { currentLanguage, localeFor } from "../i18n";

// Formatters follow the active language (en-IN / hi-IN / te-IN) and keep
// Indian conventions: lakh/crore grouping, Latin digits, day-month order.
// The time zone is the browser's own. Built lazily and cached per locale.
const cache = new Map();

// The active locale, for callers that build their own Intl formatter.
export const activeLocale = () => `${localeFor(currentLanguage())}-u-nu-latn`;

const formatter = (kind, build) => {
    const locale = activeLocale();
    const key = `${kind}:${locale}`;
    if (!cache.has(key)) cache.set(key, build(locale));
    return cache.get(key);
};

const dateTimeFormat = () =>
    formatter("dateTime", (locale) =>
        new Intl.DateTimeFormat(locale, {
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit",
        })
    );

const dateFormat = () =>
    formatter("date", (locale) =>
        new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" })
    );

const timeFormat = () =>
    formatter("time", (locale) => new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }));

const relativeFormat = () =>
    formatter("relative", (locale) => new Intl.RelativeTimeFormat(locale, { numeric: "auto" }));

const currencyFormat = () =>
    formatter("currency", (locale) =>
        new Intl.NumberFormat(locale, { style: "currency", currency: "INR", maximumFractionDigits: 0 })
    );

const valid = (value) => {
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
};

export const formatDateTime = (value) => {
    const date = valid(value);
    return date ? dateTimeFormat().format(date) : "—";
};

export const formatDate = (value) => {
    const date = valid(value);
    return date ? dateFormat().format(date) : "—";
};

export const formatTime = (value) => {
    const date = valid(value);
    return date ? timeFormat().format(date) : "—";
};

// Custom date pieces (e.g. { weekday: "short" }) in the active language.
export const formatDateParts = (value, options) => {
    const date = valid(value);
    return date
        ? formatter(`custom:${JSON.stringify(options)}`, (locale) => new Intl.DateTimeFormat(locale, options)).format(date)
        : "—";
};

// Numbers with Indian grouping (12,34,567) in the active language.
export const formatNumber = (value, options) =>
    formatter(`number:${JSON.stringify(options || {})}`, (locale) => new Intl.NumberFormat(locale, options)).format(
        value
    );

export const formatRelative = (value) => {
    const date = valid(value);

    if (!date) {
        return "—";
    }

    const seconds = Math.round((date.getTime() - Date.now()) / 1000);
    const units = [
        ["day", 86400],
        ["hour", 3600],
        ["minute", 60],
    ];
    const rtf = relativeFormat();

    for (const [unit, size] of units) {
        if (Math.abs(seconds) >= size) {
            return rtf.format(Math.round(seconds / size), unit);
        }
    }

    return i18n.t("time.justNow", { ns: "common" });
};

export const formatCurrency = (amount) => currencyFormat().format(amount || 0);

export const ageFrom = (dateOfBirth) => {
    const date = valid(dateOfBirth);

    if (!date) {
        return null;
    }

    const diff = Date.now() - date.getTime();
    return Math.floor(diff / (365.25 * 86400000));
};

// "YYYY-MM-DD" for today + offset days, in the browser's zone.
export const isoDate = (offsetDays = 0) => {
    const date = new Date(Date.now() + offsetDays * 86400000);
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

// Fallback display for an enum value with no translation. Prefer the
// helpers in lib/labels.js for anything a user reads.
export const humanize = (value) =>
    String(value || "")
        .toLowerCase()
        .replace(/_/g, " ")
        .replace(/^\w/, (c) => c.toUpperCase());
