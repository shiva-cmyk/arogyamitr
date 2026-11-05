// Turns a prescription's free-text frequency and duration into a dose
// schedule. Pure functions, so the table of supported phrases is easy to
// test. Anything we cannot read confidently is flagged for the patient to
// review rather than guessed silently.

const DEFAULT_TIMES = {
    OD: ["09:00"],
    BD: ["09:00", "21:00"],
    TDS: ["08:00", "14:00", "20:00"],
    QID: ["08:00", "12:00", "16:00", "20:00"],
    HS: ["21:30"],
};

// Morning / afternoon / night slots for "1-0-1" style notation.
const SLOT_TIMES = ["09:00", "14:00", "21:00"];

const DEFAULT_DURATION_DAYS = 30;
const MAX_DURATION_DAYS = 365;

const pad = (n) => String(n).padStart(2, "0");

const normalize = (text) =>
    String(text || "")
        .toLowerCase()
        // "b.i.d." -> "bid"; commas separate words.
        .replace(/\./g, "")
        .replace(/,/g, " ")
        .replace(/\s+/g, " ")
        .trim();

const result = (code, timesOfDay, extra = {}) => ({
    code,
    timesOfDay,
    asNeeded: false,
    recognized: true,
    ...extra,
});

// "Every 8 hours" -> evenly spaced times starting early morning (or 09:00
// for 12/24-hourly, which people take with breakfast and dinner).
const everyNHours = (hours) => {
    const start = hours >= 12 ? 9 : 6;
    const times = [];

    for (let h = start; times.length < 24 / hours; h += hours) {
        times.push(`${pad(h % 24)}:00`);
    }

    return times.sort();
};

// Returns { code, timesOfDay, asNeeded, recognized }.
const parseFrequency = (text) => {
    const value = normalize(text);

    if (!value) {
        return result("OD", DEFAULT_TIMES.OD, { recognized: false });
    }

    if (/\b(sos|prn|as needed|as required|when needed|when required|if needed|if required)\b/.test(value)) {
        return { code: "SOS", timesOfDay: [], asNeeded: true, recognized: true };
    }

    // 1-0-1, 1-1-1, 0-0-1, 1/2-0-1 style: any non-zero slot is a dose.
    const slots = value.match(/^([\d½/]+)\s*-\s*([\d½/]+)\s*-\s*([\d½/]+)(?:\s*-\s*([\d½/]+))?\b/);
    if (slots) {
        const taken = slots.slice(1).filter((s) => s !== undefined).map((s) => !/^0+$/.test(s));

        if (taken.length === 4) {
            const times = DEFAULT_TIMES.QID.filter((_, i) => taken[i]);
            return times.length ? result("SLOTS", times) : result("OD", DEFAULT_TIMES.OD, { recognized: false });
        }

        if (taken.every(Boolean)) return result("TDS", DEFAULT_TIMES.TDS);
        if (taken[0] && !taken[1] && taken[2]) return result("BD", DEFAULT_TIMES.BD);

        const times = SLOT_TIMES.filter((_, i) => taken[i]);
        return times.length ? result("SLOTS", times) : result("OD", DEFAULT_TIMES.OD, { recognized: false });
    }

    const hourly = value.match(/\b(?:every|q)\s*(\d{1,2})\s*(?:hours?|hrs?|h)\b|\b(\d{1,2})\s*(?:-\s*)?hourly\b/);
    if (hourly) {
        const hours = Number(hourly[1] || hourly[2]);

        if ([4, 6, 8, 12, 24].includes(hours)) {
            return result(`Q${hours}H`, everyNHours(hours));
        }

        return result("OD", DEFAULT_TIMES.OD, { recognized: false });
    }

    if (/\b(qid|qds|four times|4 times)\b/.test(value)) return result("QID", DEFAULT_TIMES.QID);
    if (/\b(tds|tid|thrice|three times|3 times)\b/.test(value)) return result("TDS", DEFAULT_TIMES.TDS);
    if (/\b(bd|bid|twice|two times|2 times)\b/.test(value)) return result("BD", DEFAULT_TIMES.BD);
    if (/\b(hs|at night|night|bedtime|bed time)\b/.test(value)) return result("HS", DEFAULT_TIMES.HS);
    if (/\b(od|qd|once|daily|every day|everyday|1 time|one time|morning)\b/.test(value)) {
        return result("OD", DEFAULT_TIMES.OD);
    }

    return result("OD", DEFAULT_TIMES.OD, { recognized: false });
};

const UNIT_DAYS = { day: 1, week: 7, month: 30 };

// Returns { days, openEnded, recognized }. days is null when open-ended.
const parseDuration = (text) => {
    const value = normalize(text);

    if (/\b(continue|ongoing|long term|long-term|lifelong|life long|indefinitely)\b/.test(value)) {
        return { days: null, openEnded: true, recognized: true };
    }

    const match = value.match(/(\d{1,3})\s*(d|days?|w|wks?|weeks?|m|mon|months?)\b/);

    if (match) {
        const amount = Number(match[1]);
        const unit = match[2].startsWith("d")
            ? "day"
            : match[2].startsWith("w")
                ? "week"
                : "month";
        const days = amount * UNIT_DAYS[unit];

        if (days >= 1 && days <= MAX_DURATION_DAYS) {
            return { days, openEnded: false, recognized: true };
        }
    }

    const words = value.match(/\b(a|one)\s+(day|week|month)\b/);
    if (words) {
        return { days: UNIT_DAYS[words[2]], openEnded: false, recognized: true };
    }

    return { days: DEFAULT_DURATION_DAYS, openEnded: false, recognized: false };
};

module.exports = {
    DEFAULT_TIMES,
    DEFAULT_DURATION_DAYS,
    parseFrequency,
    parseDuration,
};
