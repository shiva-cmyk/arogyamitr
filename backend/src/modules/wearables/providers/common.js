// Helpers shared by the provider adapters.
const TIMEOUT_MS = Number(process.env.WEARABLE_HTTP_TIMEOUT_MS) || 15000;

// A provider call failed. `status` is the HTTP status (or the provider's
// own status code), `code` a short machine code safe to store and log.
class ProviderError extends Error {
    constructor(message, { provider, status, code, retryable = false } = {}) {
        super(message);
        this.name = "ProviderError";
        this.provider = provider;
        this.status = status;
        this.code = code;
        this.retryable = retryable;
    }
}

// fetch with a timeout. Never logs URLs (they can carry codes) or bodies.
const httpRequest = async (provider, url, { method = "GET", headers = {}, body } = {}) => {
    let response;

    try {
        response = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (cause) {
        throw new ProviderError(`${provider} did not respond`, { provider, code: "unreachable", retryable: true, cause });
    }

    let data = null;
    const text = await response.text();

    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = null;
    }

    return { status: response.status, data };
};

const form = (params) =>
    new URLSearchParams(
        Object.entries(params)
            .filter(([, value]) => value !== undefined && value !== null && value !== "")
            .map(([key, value]) => [key, String(value)])
    ).toString();

// Keeps one sample per minute: the one furthest from `centre` (so short
// spikes and drops survive). Same rule as the mobile app and the web
// Bluetooth uploader. samples: [{ time: Date, value }]
const thinPerMinute = (samples, centre) => {
    const buckets = new Map();

    for (const sample of samples) {
        const time = sample.time.getTime();
        if (!Number.isFinite(time) || typeof sample.value !== "number" || !Number.isFinite(sample.value)) continue;

        const key = Math.floor(time / 60000);
        const current = buckets.get(key);

        if (!current || Math.abs(sample.value - centre) > Math.abs(current.value - centre)) {
            buckets.set(key, sample);
        }
    }

    return [...buckets.values()].sort((a, b) => a.time - b.time);
};

// Noon India time on a calendar day: daily totals are bucketed by day in
// Asia/Kolkata (vital.service summarizeVitals), and noon stays on the
// same day there.
const noonIst = (day) => new Date(`${day}T12:00:00+05:30`);

// "YYYY-MM-DD" today in a fixed UTC offset given in minutes.
const todayAtOffset = (offsetMinutes, now = new Date()) =>
    new Date(now.getTime() + offsetMinutes * 60000).toISOString().slice(0, 10);

// Offset in minutes of an ISO-8601 time stamp ("...+05:30", "...Z").
const offsetOf = (iso) => {
    const match = /([+-])(\d{2}):?(\d{2})$/.exec(iso || "");
    if (!match) return 0;
    const minutes = Number(match[2]) * 60 + Number(match[3]);
    return match[1] === "-" ? -minutes : minutes;
};

// "YYYY-MM-DD" today in an IANA time zone (Withings sends these).
const todayInZone = (timeZone, now = new Date()) => {
    try {
        return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    } catch {
        return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    }
};

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

module.exports = {
    ProviderError,
    httpRequest,
    form,
    thinPerMinute,
    noonIst,
    todayAtOffset,
    offsetOf,
    todayInZone,
    isNumber,
};
