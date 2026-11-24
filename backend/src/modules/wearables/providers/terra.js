// Terra (tryterra.co): one integration for Garmin, Fitbit/Google, Oura,
// Polar, Whoop, Suunto, Coros, Withings and more. Terra holds the
// provider tokens; we hold only Terra's user_id.
//
// Checked against docs.tryterra.co (Nov 2026):
//   widget      POST https://access.tryterra.co/api/widget/session
//               headers dev-id, x-api-key; body reference_id,
//               auth_success_redirect_url, auth_failure_redirect_url, ...
//               -> 201 { session_id, url, status, expires_in (86400) }
//               (the legacy /v2/auth/generateWidgetSession answers 410 for
//               accounts created after 3 Sep 2026)
//   deauth      DELETE https://access.tryterra.co/api/v2/auth/deauthenticateUser?user_id=
//   webhooks    header terra-signature "t=<unix>,v1=<hex>[,v0=...]";
//               v1 = HMAC-SHA256(signing secret, "<t>.<raw body>"); compare
//               in constant time; any non-2xx is retried; 8 s timeout.
//   events      auth { user, status, reference_id, widget_session_id },
//               deauth / access_revoked { user }, user_reauth { new_user,
//               old_user }, data { type: body|daily|sleep|activity, user, data[] }
//   models      Body: heart_data.heart_rate_data.detailed.hr_samples[{timestamp,bpm}],
//               blood_pressure_data.blood_pressure_samples[{timestamp,systolic_bp,diastolic_bp}],
//               oxygen_data.saturation_samples[{timestamp,percentage}],
//               temperature_data.body_temperature_samples[{timestamp,temperature_celsius}],
//               measurements_data.measurements[{measurement_time,weight_kg}],
//               glucose_data.blood_glucose_samples[{timestamp,blood_glucose_mg_per_dL}]
//               Daily: metadata{start_time,end_time}, distance_data.steps,
//               heart_rate_data.summary.resting_hr_bpm
//               Sleep: metadata, sleep_durations_data.asleep.duration_asleep_state_seconds,
//               respiration_data.breaths_data.avg_breaths_per_min,
//               heart_rate_data.summary.avg_hrv_rmssd
// Not verified (see DECISIONS D18): the hex encoding of v1 (implied by
// the 64-character example), whether retries are re-signed with a new
// `t` (we accept a 1 h window; replays are harmless because ingestion is
// idempotent), and the auth event's error status shape.
const crypto = require("node:crypto");

const { ProviderError, httpRequest, isNumber, offsetOf, thinPerMinute, todayAtOffset } = require("./common");

const NAME = "Terra";
const SIGNATURE_TOLERANCE_S = Number(process.env.TERRA_SIGNATURE_TOLERANCE_SECONDS) || 3600;

const apiUrl = () => (process.env.TERRA_API_URL || "https://access.tryterra.co").replace(/\/$/, "");

const isConfigured = () =>
    Boolean(process.env.TERRA_DEV_ID && process.env.TERRA_API_KEY && process.env.TERRA_WEBHOOK_SECRET);

const headers = () => ({
    "dev-id": process.env.TERRA_DEV_ID,
    "x-api-key": process.env.TERRA_API_KEY,
    "Content-Type": "application/json",
});

// The widget lets the patient pick their brand and sign in there.
const createWidgetSession = async ({ reference, successUrl, failureUrl }) => {
    const { status, data } = await httpRequest(NAME, `${apiUrl()}/api/widget/session`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
            reference_id: reference,
            auth_success_redirect_url: successUrl,
            auth_failure_redirect_url: failureUrl,
            show_disconnect: false,
        }),
    });

    if (status >= 400 || !data?.url) {
        throw new ProviderError("Terra widget session failed", { provider: NAME, status, code: "provider_error", retryable: status >= 500 });
    }

    return { url: data.url };
};

const deauthenticate = async (terraUserId) => {
    const { status } = await httpRequest(
        NAME,
        `${apiUrl()}/api/v2/auth/deauthenticateUser?user_id=${encodeURIComponent(terraUserId)}`,
        { method: "DELETE", headers: headers() }
    );

    if (status >= 400 && status !== 404) {
        throw new ProviderError("Terra deauthentication failed", { provider: NAME, status, code: "provider_error" });
    }

    return true;
};

// ---------- Webhook signature ----------

// Returns true only for a fresh, correctly signed body.
const verifySignature = (rawBody, header, now = Date.now(), secret = process.env.TERRA_WEBHOOK_SECRET) => {
    if (!secret || typeof header !== "string" || !Buffer.isBuffer(rawBody)) return false;

    const parts = header.split(",").map((part) => part.trim().split("="));
    const timestamp = parts.find(([key]) => key === "t")?.[1];
    const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);

    if (!timestamp || !/^\d{1,12}$/.test(timestamp) || signatures.length === 0) return false;
    if (Math.abs(now / 1000 - Number(timestamp)) > SIGNATURE_TOLERANCE_S) return false;

    const expected = crypto
        .createHmac("sha256", secret)
        .update(Buffer.concat([Buffer.from(`${timestamp}.`, "utf8"), rawBody]))
        .digest();

    return signatures.some((signature) => {
        if (!/^[0-9a-f]{64}$/i.test(signature || "")) return false;
        return crypto.timingSafeEqual(expected, Buffer.from(signature, "hex"));
    });
};

// For tests and tools: the header Terra would send.
const sign = (rawBody, secret, timestamp = Math.floor(Date.now() / 1000)) =>
    `t=${timestamp},v1=${crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;

// ---------- Mapping (pure) ----------

const SOURCE_APP = "TERRA";
const CLINICAL = new Set(["BLOOD_PRESSURE", "BLOOD_GLUCOSE", "WEIGHT"]);

const time = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
};

const makeReading = (terraUserId, sourceName, type, at, fields, idSuffix = at.getTime()) => ({
    type,
    ...fields,
    measuredAt: at.toISOString(),
    source: {
        kind: CLINICAL.has(type) ? "CLINICAL_DEVICE" : "WEARABLE",
        app: SOURCE_APP,
        ...(sourceName ? { device: sourceName } : {}),
    },
    externalId: `terra:${terraUserId}:${type}:${idSuffix}`,
});

const samples = (list, valueKey, timeKey = "timestamp") =>
    (Array.isArray(list) ? list : [])
        .map((s) => ({ time: time(s?.[timeKey]), value: s?.[valueKey] }))
        .filter((s) => s.time && isNumber(s.value));

const mapBody = (item, terraUserId, sourceName) => {
    const out = [];
    const r = (...args) => out.push(makeReading(terraUserId, sourceName, ...args));

    for (const s of thinPerMinute(samples(item?.heart_data?.heart_rate_data?.detailed?.hr_samples, "bpm"), 70)) {
        if (s.value > 0) r("HEART_RATE", s.time, { value: Math.round(s.value) });
    }

    for (const s of Array.isArray(item?.blood_pressure_data?.blood_pressure_samples) ? item.blood_pressure_data.blood_pressure_samples : []) {
        const at = time(s?.timestamp);
        if (at && isNumber(s.systolic_bp) && isNumber(s.diastolic_bp)) {
            r("BLOOD_PRESSURE", at, { systolic: Math.round(s.systolic_bp), diastolic: Math.round(s.diastolic_bp) });
        }
    }

    // Lowest saturation per minute (furthest from 100).
    for (const s of thinPerMinute(samples(item?.oxygen_data?.saturation_samples, "percentage"), 100)) {
        if (s.value > 0) r("SPO2", s.time, { value: Math.round(s.value) });
    }

    for (const s of samples(item?.temperature_data?.body_temperature_samples, "temperature_celsius")) {
        r("TEMPERATURE", s.time, { value: Math.round(s.value * 10) / 10 });
    }

    for (const s of samples(item?.measurements_data?.measurements, "weight_kg", "measurement_time")) {
        if (s.value > 0) r("WEIGHT", s.time, { value: Math.round(s.value * 10) / 10 });
    }

    for (const s of samples(item?.glucose_data?.blood_glucose_samples, "blood_glucose_mg_per_dL")) {
        if (s.value > 0) r("BLOOD_GLUCOSE", s.time, { value: Math.round(s.value) });
    }

    return out;
};

// Steps and resting heart rate for days that are over (in the payload's
// own UTC offset); today's numbers are still changing.
const mapDaily = (item, terraUserId, sourceName, now = new Date()) => {
    const start = item?.metadata?.start_time;
    if (typeof start !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(start)) return [];

    const day = start.slice(0, 10);
    if (day >= todayAtOffset(offsetOf(start), now)) return [];

    const out = [];
    const noon = new Date(`${day}T12:00:00+05:30`);
    const steps = item?.distance_data?.steps;
    const resting = item?.heart_rate_data?.summary?.resting_hr_bpm;

    if (isNumber(steps) && steps > 0) out.push(makeReading(terraUserId, sourceName, "STEPS", noon, { value: Math.round(steps) }, day));
    if (isNumber(resting) && resting > 0) {
        out.push(makeReading(terraUserId, sourceName, "RESTING_HEART_RATE", noon, { value: Math.round(resting) }, day));
    }

    return out;
};

// One reading per sleep session, at wake-up.
const mapSleep = (item, terraUserId, sourceName) => {
    const end = time(item?.metadata?.end_time);
    if (!end) return [];

    const out = [];
    const id = end.getTime();
    const asleep = item?.sleep_durations_data?.asleep?.duration_asleep_state_seconds;
    const breaths = item?.respiration_data?.breaths_data?.avg_breaths_per_min;
    const hrv = item?.heart_rate_data?.summary?.avg_hrv_rmssd;

    if (isNumber(asleep) && asleep > 0) out.push(makeReading(terraUserId, sourceName, "SLEEP", end, { value: Math.min(1440, Math.round(asleep / 60)) }, id));
    if (isNumber(breaths) && breaths > 0) out.push(makeReading(terraUserId, sourceName, "RESPIRATORY_RATE", end, { value: Math.round(breaths * 10) / 10 }, id));
    if (isNumber(hrv) && hrv > 0) out.push(makeReading(terraUserId, sourceName, "HRV", end, { value: Math.round(hrv) }, id));

    return out;
};

const MAPPERS = { body: mapBody, daily: mapDaily, sleep: mapSleep };

// A data event -> vitals readings. Activity (workouts) is not stored.
const mapDataEvent = (event, now = new Date()) => {
    const mapper = MAPPERS[event?.type];
    const terraUserId = event?.user?.user_id;
    if (!mapper || !terraUserId || !Array.isArray(event.data)) return [];

    const sourceName = typeof event.user.provider === "string" ? event.user.provider.slice(0, 60) : undefined;
    return event.data.flatMap((item) => mapper(item, terraUserId, sourceName, now));
};

module.exports = {
    id: "TERRA",
    slug: "terra",
    name: NAME,
    kind: "widget",
    isConfigured,
    createWidgetSession,
    deauthenticate,
    verifySignature,
    sign,
    mapDataEvent,
    mapBody,
    mapDaily,
    mapSleep,
};
