// Demo provider for Expo Go and simulators, where Health Connect and
// HealthKit cannot run. Produces plausible, deterministic readings (the same
// time always gives the same value and externalId), so re-syncs de-dup like
// real data. Readings are tagged source.app = "DEMO_MOCK" and the device
// says "Demo data", and the provider is off unless a developer turns it on
// in Settings: demo numbers must never pass for a patient's real vitals.
import {
    addLocalDays,
    classifySourceKind,
    localNoon,
    makeReading,
    mapDailySteps,
    startOfLocalDay,
} from "../mappers/common";
import { ALL_VITAL_TYPES, SOURCE_APPS } from "../vitalTypes";

const HOUR = 60 * 60 * 1000;
const DEVICE = "Demo data (not a real measurement)";

// Deterministic 0..1 from a timestamp.
export const noise = (t) => {
    const x = Math.sin(t / 1000 / 997) * 43758.5453;
    return x - Math.floor(x);
};

// [everyMs, offsetMs within the period, value(t)]
const SCHEDULE = {
    HEART_RATE: [HOUR / 2, 0, (t) => ({ value: 62 + Math.round(noise(t) * 30) })],
    SPO2: [3 * HOUR, 0, (t) => ({ value: 95 + Math.round(noise(t) * 4) })],
    RESPIRATORY_RATE: [6 * HOUR, 0, (t) => ({ value: 13 + Math.round(noise(t) * 5) })],
    RESTING_HEART_RATE: [24 * HOUR, 0.5 * HOUR, (t) => ({ value: 58 + Math.round(noise(t) * 10) })],
    HRV: [24 * HOUR, 1 * HOUR, (t) => ({ value: 35 + Math.round(noise(t) * 25) })],
    SLEEP: [24 * HOUR, 1.5 * HOUR, (t) => ({ value: 360 + Math.round(noise(t) * 120) })],
    BLOOD_PRESSURE: [
        24 * HOUR,
        2.5 * HOUR,
        (t) => ({ systolic: 116 + Math.round(noise(t) * 18), diastolic: 74 + Math.round(noise(t + 1) * 12) }),
    ],
    BLOOD_GLUCOSE: [24 * HOUR, 3.5 * HOUR, (t) => ({ value: 90 + Math.round(noise(t) * 45) })],
    TEMPERATURE: [24 * HOUR, 4.5 * HOUR, (t) => ({ value: 36.5 + Math.round(noise(t) * 6) / 10 })],
    WEIGHT: [7 * 24 * HOUR, 2 * HOUR, (t) => ({ value: 68 + Math.round(noise(t) * 20) / 10 })],
};

export const generateMockReadings = (type, start, end) => {
    const entry = SCHEDULE[type];
    if (!entry) return [];

    const [every, offset, valueAt] = entry;
    const startMs = start.getTime();
    const endMs = end.getTime();
    const readings = [];
    let t = Math.ceil((startMs - offset) / every) * every + offset;

    for (; t < endMs; t += every) {
        if (t < startMs) continue;

        const reading = makeReading({
            type,
            ...valueAt(t),
            measuredAt: new Date(t),
            kind: classifySourceKind({ vitalType: type, deviceType: "watch" }),
            app: SOURCE_APPS.MOCK,
            device: DEVICE,
            externalId: `mock:${type}:${t}`,
        });

        if (reading) readings.push(reading);
    }

    return readings;
};

export const createMockProvider = () => ({
    id: "MOCK",
    label: "Demo data",
    supportedTypes: ALL_VITAL_TYPES,
    backfillDays: 14,
    isAvailable: async () => ({ available: true }),
    getPermissions: async () => ({
        granted: ALL_VITAL_TYPES,
        historyAccess: true,
        backgroundAccess: true,
    }),
    requestPermissions: async () => ({
        granted: ALL_VITAL_TYPES,
        historyAccess: true,
        backgroundAccess: true,
    }),
    readReadings: async (type, start, end) => generateMockReadings(type, start, end),
    readDailySteps: async (start, end) => {
        const buckets = [];
        for (let day = startOfLocalDay(start); day < end; day = addLocalDays(day, 1)) {
            buckets.push({ start: day, count: 4000 + Math.round(noise(localNoon(day).getTime()) * 6000), device: DEVICE });
        }
        return mapDailySteps(buckets, SOURCE_APPS.MOCK, "mock");
    },
    openSettings: () => {},
});
