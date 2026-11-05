// Health Connect (Android) records -> backend readings.
// Record shapes: react-native-health-connect v4 `readRecords` results.
import { SOURCE_APPS } from "../vitalTypes";
import {
    classifySourceKind,
    makeReading,
    mapDailySteps,
    thinHeartRateSamples,
    toCelsius,
    toKilograms,
    toMgPerDl,
    toMmHg,
    toPercent,
} from "./common";

const APP = SOURCE_APPS.HEALTH_CONNECT;

// Backend vital type -> Health Connect record type.
export const HC_RECORD_TYPES = {
    HEART_RATE: "HeartRate",
    RESTING_HEART_RATE: "RestingHeartRate",
    SPO2: "OxygenSaturation",
    BLOOD_PRESSURE: "BloodPressure",
    TEMPERATURE: "BodyTemperature",
    RESPIRATORY_RATE: "RespiratoryRate",
    HRV: "HeartRateVariabilityRmssd",
    STEPS: "Steps",
    SLEEP: "SleepSession",
    WEIGHT: "Weight",
    BLOOD_GLUCOSE: "BloodGlucose",
};

// androidx.health.connect.client.records.metadata.Device.TYPE_*
const HC_DEVICE_TYPES = {
    1: "watch",
    2: "phone",
    3: "scale",
    4: "ring",
    5: "head_mounted",
    6: "band",
    7: "chest_strap",
    8: "smart_display",
};

// Metadata.RECORDING_METHOD_MANUAL_ENTRY
const RECORDING_METHOD_MANUAL_ENTRY = 3;

// SleepSessionRecord.STAGE_TYPE_*: 1 sleeping, 4 light, 5 deep, 6 REM count
// as asleep; 0 unknown, 2 awake, 3 out of bed, 7 awake in bed do not.
const ASLEEP_STAGES = [1, 4, 5, 6];

const minutesBetween = (start, end) => (new Date(end) - new Date(start)) / 60000;

export const hcSource = (record, vitalType) => {
    const metadata = record?.metadata || {};
    const device = metadata.device || {};
    const deviceType = HC_DEVICE_TYPES[device.type] || "unknown";
    const deviceName = [device.manufacturer, device.model].filter(Boolean).join(" ");

    return {
        kind: classifySourceKind({
            vitalType,
            deviceType,
            manual: metadata.recordingMethod === RECORDING_METHOD_MANUAL_ENTRY,
        }),
        app: APP,
        // e.g. "Samsung Galaxy Watch6" or the writing app's package name.
        device: deviceName || metadata.dataOrigin || undefined,
    };
};

const idOf = (record) => record?.metadata?.id;

// Minutes asleep: the sum of sleeping stages if the session has stages,
// otherwise the whole session.
export const sleepMinutes = (record) => {
    const stages = record.stages || [];
    if (stages.length === 0) return minutesBetween(record.startTime, record.endTime);

    return stages
        .filter((stage) => ASLEEP_STAGES.includes(stage.stage))
        .reduce((total, stage) => total + minutesBetween(stage.startTime, stage.endTime), 0);
};

// One record can produce several readings (heart-rate series).
export const mapHealthConnectRecord = (vitalType, record) => {
    const id = idOf(record);
    if (!record || !id) return [];

    const source = hcSource(record, vitalType);
    const base = { type: vitalType, ...source, externalId: `hc:${id}` };
    const one = (fields) => {
        const reading = makeReading({ ...base, ...fields });
        return reading ? [reading] : [];
    };

    switch (vitalType) {
        case "HEART_RATE":
            return thinHeartRateSamples(
                (record.samples || []).map((sample) => ({ time: sample.time, bpm: sample.beatsPerMinute }))
            )
                .map((sample) =>
                    makeReading({
                        ...base,
                        value: sample.bpm,
                        measuredAt: sample.time,
                        externalId: `hc:${id}:${new Date(sample.time).toISOString()}`,
                    })
                )
                .filter(Boolean);
        case "RESTING_HEART_RATE":
            return one({ value: record.beatsPerMinute, measuredAt: record.time });
        case "SPO2":
            return one({ value: toPercent(record.percentage), measuredAt: record.time });
        case "BLOOD_PRESSURE":
            return one({
                systolic: toMmHg(record.systolic),
                diastolic: toMmHg(record.diastolic),
                measuredAt: record.time,
            });
        case "TEMPERATURE":
            return one({ value: toCelsius(record.temperature), measuredAt: record.time });
        case "RESPIRATORY_RATE":
            return one({ value: record.rate, measuredAt: record.time });
        case "HRV":
            return one({ value: record.heartRateVariabilityMillis, measuredAt: record.time });
        case "SLEEP":
            return one({ value: sleepMinutes(record), measuredAt: record.endTime });
        case "WEIGHT":
            return one({ value: toKilograms(record.weight), measuredAt: record.time });
        case "BLOOD_GLUCOSE":
            return one({ value: toMgPerDl(record.level), measuredAt: record.time });
        default:
            return [];
    }
};

export const mapHealthConnectRecords = (vitalType, records) =>
    (records || []).flatMap((record) => mapHealthConnectRecord(vitalType, record));

// `aggregateGroupByPeriod` results for Steps:
// [{ result: { COUNT_TOTAL, dataOrigins }, startTime, endTime }]
export const mapHealthConnectDailySteps = (groups) =>
    mapDailySteps(
        (groups || []).map((group) => ({
            start: group.startTime,
            count: group.result?.COUNT_TOTAL,
        })),
        APP,
        "hc"
    );
