// HealthKit (iOS) samples -> backend readings.
// Sample shapes: @kingstinct/react-native-healthkit v16
// ({ uuid, quantity, unit, startDate, endDate, device, sourceRevision, metadata }).
import { SOURCE_APPS } from "../vitalTypes";
import {
    classifySourceKind,
    makeReading,
    mapDailySteps,
    thinHeartRateSamples,
    toCelsius,
    toKilograms,
    toMgPerDl,
    toPercent,
} from "./common";

const APP = SOURCE_APPS.HEALTHKIT;

// Backend vital type -> HealthKit identifier and the unit we ask for.
// BLOOD_PRESSURE reads systolic and diastolic samples and pairs them.
// HRV: Apple only records SDNN (Health Connect records RMSSD); both are
// sent as HRV in ms, and a patient's trend always comes from one platform.
export const HK_QUANTITY_TYPES = {
    HEART_RATE: { identifier: "HKQuantityTypeIdentifierHeartRate", unit: "count/min" },
    RESTING_HEART_RATE: { identifier: "HKQuantityTypeIdentifierRestingHeartRate", unit: "count/min" },
    SPO2: { identifier: "HKQuantityTypeIdentifierOxygenSaturation", unit: "%" },
    TEMPERATURE: { identifier: "HKQuantityTypeIdentifierBodyTemperature", unit: "degC" },
    RESPIRATORY_RATE: { identifier: "HKQuantityTypeIdentifierRespiratoryRate", unit: "count/min" },
    HRV: { identifier: "HKQuantityTypeIdentifierHeartRateVariabilitySDNN", unit: "ms" },
    STEPS: { identifier: "HKQuantityTypeIdentifierStepCount", unit: "count" },
    WEIGHT: { identifier: "HKQuantityTypeIdentifierBodyMass", unit: "kg" },
    BLOOD_GLUCOSE: { identifier: "HKQuantityTypeIdentifierBloodGlucose", unit: "mg/dL" },
};

export const HK_BP_SYSTOLIC = "HKQuantityTypeIdentifierBloodPressureSystolic";
export const HK_BP_DIASTOLIC = "HKQuantityTypeIdentifierBloodPressureDiastolic";
export const HK_SLEEP = "HKCategoryTypeIdentifierSleepAnalysis";

// Everything we ask permission to read.
export const HK_READ_PERMISSIONS = [
    ...Object.values(HK_QUANTITY_TYPES).map((entry) => entry.identifier),
    HK_BP_SYSTOLIC,
    HK_BP_DIASTOLIC,
    HK_SLEEP,
];

// HKCategoryValueSleepAnalysis: 1 asleep (unspecified), 3 core, 4 deep,
// 5 REM. 0 in bed and 2 awake are not sleep.
const ASLEEP_VALUES = [1, 3, 4, 5];

const guessDeviceType = (sample) => {
    const text = [
        sample?.device?.name,
        sample?.device?.model,
        sample?.sourceRevision?.productType,
        sample?.sourceRevision?.source?.name,
    ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

    if (/watch/.test(text)) return "watch";
    if (/ring|oura|ultrahuman/.test(text)) return "ring";
    if (/band|fitbit|amazfit|whoop|garmin/.test(text)) return "band";
    if (/iphone/.test(text)) return "phone";
    return "unknown";
};

export const hkSource = (sample, vitalType) => {
    const deviceName = [sample?.device?.manufacturer, sample?.device?.name || sample?.device?.model]
        .filter(Boolean)
        .join(" ");

    return {
        kind: classifySourceKind({
            vitalType,
            deviceType: guessDeviceType(sample),
            manual: sample?.metadata?.HKWasUserEntered === true,
        }),
        app: APP,
        device: deviceName || sample?.sourceRevision?.source?.name || undefined,
    };
};

// Value of one quantity sample in the backend's canonical unit.
export const hkCanonicalValue = (vitalType, sample) => {
    const { quantity, unit } = sample;

    switch (vitalType) {
        case "SPO2":
            return toPercent(quantity);
        case "TEMPERATURE":
            return toCelsius(quantity, unit);
        case "WEIGHT":
            return toKilograms(quantity, unit);
        case "BLOOD_GLUCOSE":
            return toMgPerDl(quantity, unit);
        default:
            return quantity;
    }
};

export const mapHealthKitQuantitySamples = (vitalType, samples) => {
    const list = samples || [];

    // Watches write heart rate every few seconds during workouts; keep at
    // most one sample per minute (the most extreme one).
    const chosen =
        vitalType === "HEART_RATE"
            ? new Set(
                thinHeartRateSamples(
                    list.map((sample) => ({ time: sample.startDate, bpm: sample.quantity, uuid: sample.uuid }))
                ).map((sample) => sample.uuid)
            )
            : null;

    return list
        .filter((sample) => !chosen || chosen.has(sample.uuid))
        .map((sample) =>
            makeReading({
                type: vitalType,
                value: hkCanonicalValue(vitalType, sample),
                measuredAt: sample.startDate,
                ...hkSource(sample, vitalType),
                externalId: sample.uuid ? `hk:${sample.uuid}` : null,
            })
        )
        .filter(Boolean);
};

// HealthKit stores a BP reading as a correlation of two quantity samples
// with the same timestamps. Pairs each systolic with the diastolic taken at
// the same moment (within 1 s) from the same source; unpaired halves are
// dropped. The systolic sample's uuid identifies the pair.
export const pairBloodPressure = (systolicSamples, diastolicSamples) => {
    const unused = [...(diastolicSamples || [])];
    const sourceOf = (sample) => sample?.sourceRevision?.source?.bundleIdentifier || "";
    const readings = [];

    for (const systolic of systolicSamples || []) {
        const time = new Date(systolic.startDate).getTime();
        const index = unused.findIndex(
            (diastolic) =>
                Math.abs(new Date(diastolic.startDate).getTime() - time) <= 1000 &&
                sourceOf(diastolic) === sourceOf(systolic)
        );

        if (index === -1) continue;

        const [diastolic] = unused.splice(index, 1);
        const reading = makeReading({
            type: "BLOOD_PRESSURE",
            systolic: systolic.quantity,
            diastolic: diastolic.quantity,
            measuredAt: systolic.startDate,
            ...hkSource(systolic, "BLOOD_PRESSURE"),
            externalId: systolic.uuid ? `hk:${systolic.uuid}` : null,
        });

        if (reading) readings.push(reading);
    }

    return readings;
};

// One SLEEP reading per asleep segment; the server adds them up per day.
export const mapHealthKitSleep = (samples) =>
    (samples || [])
        .filter((sample) => ASLEEP_VALUES.includes(sample.value))
        .map((sample) =>
            makeReading({
                type: "SLEEP",
                value: (new Date(sample.endDate) - new Date(sample.startDate)) / 60000,
                measuredAt: sample.endDate,
                ...hkSource(sample, "SLEEP"),
                externalId: sample.uuid ? `hk:${sample.uuid}` : null,
            })
        )
        .filter(Boolean);

// `queryStatisticsCollectionForQuantity(StepCount, ["cumulativeSum"], ...,
// { day: 1 })` results: [{ startDate, endDate, sumQuantity: { quantity } }]
export const mapHealthKitDailySteps = (statistics) =>
    mapDailySteps(
        (statistics || []).map((entry) => ({
            start: entry.startDate,
            count: entry.sumQuantity?.quantity,
        })),
        APP,
        "hk"
    );
