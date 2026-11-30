// Converts between wall-clock times in an IANA time zone and UTC instants,
// using only the built-in Intl API.

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const WEEKDAYS = [
    "SUNDAY",
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
];

const partsInZone = (instant, timeZone) => {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    }).formatToParts(instant);

    return Object.fromEntries(
        parts
            .filter((part) => part.type !== "literal")
            .map((part) => [part.type, Number(part.value)])
    );
};

// Minutes the zone is ahead of UTC at the given instant.
const offsetMinutes = (instant, timeZone) => {
    const p = partsInZone(instant, timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);

    return Math.round((asUtc - instant.getTime()) / 60000);
};

const isValidDateString = (date) => {
    if (typeof date !== "string" || !DATE_PATTERN.test(date)) {
        return false;
    }

    const [year, month, day] = date.split("-").map(Number);
    const check = new Date(Date.UTC(year, month - 1, day));

    return (
        check.getUTCFullYear() === year &&
        check.getUTCMonth() === month - 1 &&
        check.getUTCDate() === day
    );
};

// "2026-11-05" + "09:30" in Asia/Kolkata -> 2026-11-05T04:00:00.000Z
const zonedToUtc = (date, time, timeZone) => {
    if (!isValidDateString(date) || !TIME_PATTERN.test(time)) {
        throw new Error(`Invalid date/time: ${date} ${time}`);
    }

    const [year, month, day] = date.split("-").map(Number);
    const [hour, minute] = time.split(":").map(Number);
    const naive = Date.UTC(year, month - 1, day, hour, minute);

    // Two passes handle zones whose offset differs across the day (DST).
    let instant = new Date(naive - offsetMinutes(new Date(naive), timeZone) * 60000);
    instant = new Date(naive - offsetMinutes(instant, timeZone) * 60000);

    return instant;
};

// The calendar date ("YYYY-MM-DD") of an instant in a zone.
const localDateOf = (instant, timeZone) => {
    const p = partsInZone(instant, timeZone);
    const pad = (n) => String(n).padStart(2, "0");

    return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
};

const weekdayOf = (date) => {
    const [year, month, day] = date.split("-").map(Number);

    return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
};

module.exports = {
    isValidDateString,
    zonedToUtc,
    localDateOf,
    weekdayOf,
};
