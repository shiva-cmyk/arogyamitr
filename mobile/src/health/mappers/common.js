// Shared helpers that turn platform health records into the backend's
// reading shape:
//   { type, value | systolic+diastolic, unit, measuredAt,
//     source: { kind, app, device }, externalId }
import { LB_TO_KG, MMOL_TO_MG_DL, VITAL_TYPES } from "../vitalTypes";

export const round = (value, decimals = 0) => {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
};

const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);

const lower = (value) => String(value || "").toLowerCase();

// ---------- Unit conversion ----------
// Each converter accepts a plain number (already canonical), a
// { value, unit } pair, or a platform "result" object such as Health
// Connect's { inCelsius, inFahrenheit }. Returns null if it can't convert.

export const fahrenheitToCelsius = (f) => ((f - 32) * 5) / 9;

export const toCelsius = (input, unit) => {
    if (isFiniteNumber(input)) {
        const u = lower(unit);
        return u === "degf" || u === "fahrenheit" || u === "°f" || u === "f" ? fahrenheitToCelsius(input) : input;
    }
    if (!input || typeof input !== "object") return null;
    if (isFiniteNumber(input.inCelsius)) return input.inCelsius;
    if (isFiniteNumber(input.inFahrenheit)) return fahrenheitToCelsius(input.inFahrenheit);
    if (isFiniteNumber(input.value)) return toCelsius(input.value, input.unit);
    return null;
};

const MASS_TO_KG = {
    kg: 1,
    kilograms: 1,
    g: 0.001,
    grams: 0.001,
    lb: LB_TO_KG,
    lbs: LB_TO_KG,
    pounds: LB_TO_KG,
    oz: LB_TO_KG / 16,
    ounces: LB_TO_KG / 16,
    st: LB_TO_KG * 14,
};

export const toKilograms = (input, unit) => {
    if (isFiniteNumber(input)) {
        const factor = unit === undefined ? 1 : MASS_TO_KG[lower(unit)];
        return factor ? input * factor : null;
    }
    if (!input || typeof input !== "object") return null;
    if (isFiniteNumber(input.inKilograms)) return input.inKilograms;
    if (isFiniteNumber(input.inPounds)) return input.inPounds * LB_TO_KG;
    if (isFiniteNumber(input.inGrams)) return input.inGrams / 1000;
    if (isFiniteNumber(input.value)) return toKilograms(input.value, input.unit);
    return null;
};

// HealthKit writes mmol/L as "mmol<180.1558800000541>/L".
const isMmolPerLitre = (unit) => {
    const u = lower(unit);
    return u === "millimolesperliter" || u === "mmol/l" || /^mmol<[\d.]+>\/l$/.test(u);
};

export const toMgPerDl = (input, unit) => {
    if (isFiniteNumber(input)) {
        if (isMmolPerLitre(unit)) return input * MMOL_TO_MG_DL;
        const u = lower(unit);
        return u === "" || u === "mg/dl" || u === "milligramsperdeciliter" ? input : null;
    }
    if (!input || typeof input !== "object") return null;
    if (isFiniteNumber(input.inMilligramsPerDeciliter)) return input.inMilligramsPerDeciliter;
    if (isFiniteNumber(input.inMillimolesPerLiter)) return input.inMillimolesPerLiter * MMOL_TO_MG_DL;
    if (isFiniteNumber(input.value)) return toMgPerDl(input.value, input.unit);
    return null;
};

// SpO2 may come as a fraction (HealthKit "%" unit gives 0.97) or a percent.
export const toPercent = (value) => {
    if (!isFiniteNumber(value)) return null;
    return value > 0 && value <= 1 ? value * 100 : value;
};

export const toMmHg = (input) => {
    if (isFiniteNumber(input)) return input;
    if (!input || typeof input !== "object") return null;
    if (isFiniteNumber(input.inMillimetersOfMercury)) return input.inMillimetersOfMercury;
    if (isFiniteNumber(input.value)) return input.value;
    return null;
};

// ---------- Where the reading came from ----------

const WEARABLE_DEVICES = ["watch", "ring", "band", "chest_strap", "head_mounted"];

// Measurements normally taken with a dedicated home device (BP cuff,
// glucometer, thermometer, scale) rather than a wearable.
const DEVICE_MEASURED_TYPES = ["BLOOD_PRESSURE", "BLOOD_GLUCOSE", "TEMPERATURE", "WEIGHT"];

// Backend kinds: WEARABLE | CLINICAL_DEVICE | MANUAL | LAB.
// - Typed in by hand (recording method / HKWasUserEntered): MANUAL. Doctors
//   should know a number was not measured by a device.
// - From a watch, ring, band or strap: WEARABLE.
// - BP, glucose, temperature, weight from any other device: CLINICAL_DEVICE.
// - Everything else (phone-derived HR, sleep, steps): WEARABLE.
export const classifySourceKind = ({ vitalType, deviceType, manual }) => {
    if (manual) return "MANUAL";
    if (WEARABLE_DEVICES.includes(deviceType)) return "WEARABLE";
    if (DEVICE_MEASURED_TYPES.includes(vitalType)) return "CLINICAL_DEVICE";
    return "WEARABLE";
};

// ---------- Reading construction ----------

const toIso = (date) => {
    const parsed = date instanceof Date ? date : new Date(date);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

// Range checks mirror the backend so obviously wrong values are dropped on
// the phone instead of being rejected after upload.
export const isPlausible = (reading) => {
    const spec = VITAL_TYPES[reading.type];
    if (!spec || !reading.measuredAt) return false;

    if (reading.type === "BLOOD_PRESSURE") {
        const { systolic, diastolic } = reading;
        return (
            isFiniteNumber(systolic) &&
            isFiniteNumber(diastolic) &&
            systolic >= 50 &&
            systolic <= 260 &&
            diastolic >= 30 &&
            diastolic <= 160 &&
            diastolic < systolic
        );
    }

    return isFiniteNumber(reading.value) && reading.value >= spec.min && reading.value <= spec.max;
};

// Returns a reading in the backend's shape, or null if it is unusable.
export const makeReading = ({
    type,
    value,
    systolic,
    diastolic,
    measuredAt,
    kind,
    app,
    device,
    externalId,
}) => {
    const spec = VITAL_TYPES[type];
    if (!spec || !externalId) return null;

    const reading = {
        type,
        unit: spec.unit,
        measuredAt: toIso(measuredAt),
        source: {
            kind,
            app,
            ...(device ? { device: String(device).slice(0, 120) } : {}),
        },
        externalId: String(externalId).slice(0, 200),
    };

    if (type === "BLOOD_PRESSURE") {
        reading.systolic = isFiniteNumber(systolic) ? round(systolic) : systolic;
        reading.diastolic = isFiniteNumber(diastolic) ? round(diastolic) : diastolic;
    } else {
        reading.value = isFiniteNumber(value) ? round(value, spec.decimals) : value;
    }

    return isPlausible(reading) ? reading : null;
};

// ---------- Local calendar days (daily steps) ----------

const pad = (n) => String(n).padStart(2, "0");

export const localDayKey = (date) => {
    const d = new Date(date);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const startOfLocalDay = (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
};

export const addLocalDays = (date, days) => {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d;
};

// Local noon: the server buckets days in Asia/Kolkata, and noon stays on the
// same calendar day for any phone time zone within +-11 h of India.
export const localNoon = (date) => {
    const d = startOfLocalDay(date);
    d.setHours(12);
    return d;
};

// One STEPS reading per complete local day.
// buckets: [{ start: Date|string, count: number, device?: string }]
export const mapDailySteps = (buckets, app, idPrefix) =>
    (buckets || [])
        .filter((bucket) => isFiniteNumber(bucket.count) && bucket.count > 0)
        .map((bucket) =>
            makeReading({
                type: "STEPS",
                value: bucket.count,
                measuredAt: localNoon(bucket.start),
                kind: "WEARABLE",
                app,
                device: bucket.device,
                externalId: `${idPrefix}:steps:${localDayKey(bucket.start)}`,
            })
        )
        .filter(Boolean);

// Keeps one heart-rate sample per bucket (default one minute): the one
// furthest from 70 bpm, so short spikes and drops are not averaged away.
export const thinHeartRateSamples = (samples, bucketMs = 60000) => {
    const buckets = new Map();

    for (const sample of samples || []) {
        const time = new Date(sample.time).getTime();
        if (!Number.isFinite(time) || !isFiniteNumber(sample.bpm)) continue;

        const key = Math.floor(time / bucketMs);
        const current = buckets.get(key);
        if (!current || Math.abs(sample.bpm - 70) > Math.abs(current.bpm - 70)) {
            buckets.set(key, sample);
        }
    }

    return [...buckets.values()].sort((a, b) => new Date(a.time) - new Date(b.time));
};
