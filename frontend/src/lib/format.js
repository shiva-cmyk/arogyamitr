// Display helpers. Dates show in the user's local time zone.

const dateTimeFormat = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
});

const dateFormat = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
});

const timeFormat = new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
});

const valid = (value) => {
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
};

export const formatDateTime = (value) => {
    const date = valid(value);
    return date ? dateTimeFormat.format(date) : "—";
};

export const formatDate = (value) => {
    const date = valid(value);
    return date ? dateFormat.format(date) : "—";
};

export const formatTime = (value) => {
    const date = valid(value);
    return date ? timeFormat.format(date) : "—";
};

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
    const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

    for (const [unit, size] of units) {
        if (Math.abs(seconds) >= size) {
            return rtf.format(Math.round(seconds / size), unit);
        }
    }

    return "just now";
};

export const formatCurrency = (amount) =>
    new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 0,
    }).format(amount || 0);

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

export const humanize = (value) =>
    String(value || "")
        .toLowerCase()
        .replace(/_/g, " ")
        .replace(/^\w/, (c) => c.toUpperCase());
