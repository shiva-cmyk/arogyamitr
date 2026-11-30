import {
    HC_RECORD_TYPES,
    hcSource,
    mapHealthConnectDailySteps,
    mapHealthConnectRecord,
    mapHealthConnectRecords,
    sleepMinutes,
} from "../src/health/mappers/healthConnect";
import { ALL_VITAL_TYPES } from "../src/health/vitalTypes";

const T = "2026-11-04T04:30:00.000Z";

const watch = { manufacturer: "Samsung", model: "Galaxy Watch6", type: 1 };
const meta = (id, extra = {}) => ({
    id,
    dataOrigin: "com.samsung.android.wear.shealth",
    device: watch,
    recordingMethod: 2,
    ...extra,
});

describe("Health Connect mapper", () => {
    it("covers every backend vital type", () => {
        expect(Object.keys(HC_RECORD_TYPES).sort()).toEqual([...ALL_VITAL_TYPES].sort());
    });

    it("maps heart-rate series to one reading per sample with stable externalIds", () => {
        const readings = mapHealthConnectRecord("HEART_RATE", {
            startTime: T,
            endTime: "2026-11-04T04:35:00.000Z",
            samples: [
                { time: "2026-11-04T04:30:00.000Z", beatsPerMinute: 71 },
                { time: "2026-11-04T04:31:00.000Z", beatsPerMinute: 88 },
            ],
            metadata: meta("hr-1"),
        });

        expect(readings).toEqual([
            {
                type: "HEART_RATE",
                unit: "bpm",
                value: 71,
                measuredAt: "2026-11-04T04:30:00.000Z",
                source: { kind: "WEARABLE", app: "HEALTH_CONNECT", device: "Samsung Galaxy Watch6" },
                externalId: "hc:hr-1:2026-11-04T04:30:00.000Z",
            },
            expect.objectContaining({ value: 88, externalId: "hc:hr-1:2026-11-04T04:31:00.000Z" }),
        ]);
    });

    it("maps resting HR, SpO2, respiratory rate and HRV", () => {
        expect(
            mapHealthConnectRecord("RESTING_HEART_RATE", { time: T, beatsPerMinute: 58, metadata: meta("r") })[0]
        ).toMatchObject({ type: "RESTING_HEART_RATE", value: 58, unit: "bpm", externalId: "hc:r" });

        expect(
            mapHealthConnectRecord("SPO2", { time: T, percentage: 96.5, metadata: meta("s") })[0]
        ).toMatchObject({ type: "SPO2", value: 96.5, unit: "%" });

        expect(
            mapHealthConnectRecord("RESPIRATORY_RATE", { time: T, rate: 15, metadata: meta("rr") })[0]
        ).toMatchObject({ type: "RESPIRATORY_RATE", value: 15, unit: "breaths/min" });

        expect(
            mapHealthConnectRecord("HRV", { time: T, heartRateVariabilityMillis: 42.37, metadata: meta("h") })[0]
        ).toMatchObject({ type: "HRV", value: 42.4, unit: "ms" });
    });

    it("maps blood pressure as one paired reading from a cuff as CLINICAL_DEVICE", () => {
        const [reading] = mapHealthConnectRecord("BLOOD_PRESSURE", {
            time: T,
            systolic: { inMillimetersOfMercury: 128.4 },
            diastolic: { inMillimetersOfMercury: 82 },
            metadata: { id: "bp-1", dataOrigin: "com.omronhealthcare.omronconnect", device: { type: 0 } },
        });

        expect(reading).toEqual({
            type: "BLOOD_PRESSURE",
            unit: "mmHg",
            systolic: 128,
            diastolic: 82,
            measuredAt: T,
            source: { kind: "CLINICAL_DEVICE", app: "HEALTH_CONNECT", device: "com.omronhealthcare.omronconnect" },
            externalId: "hc:bp-1",
        });
    });

    it("converts temperature, weight and glucose to canonical units", () => {
        expect(
            mapHealthConnectRecord("TEMPERATURE", {
                time: T,
                temperature: { inFahrenheit: 100.4 },
                metadata: meta("t"),
            })[0]
        ).toMatchObject({ value: 38, unit: "°C" });

        expect(
            mapHealthConnectRecord("WEIGHT", { time: T, weight: { inPounds: 165 }, metadata: meta("w") })[0]
        ).toMatchObject({ value: 74.8, unit: "kg" });

        expect(
            mapHealthConnectRecord("BLOOD_GLUCOSE", {
                time: T,
                level: { inMillimolesPerLiter: 6.1 },
                metadata: meta("g", { device: { type: 0 } }),
            })[0]
        ).toMatchObject({ value: 110, unit: "mg/dL", source: { kind: "CLINICAL_DEVICE" } });
    });

    it("counts only asleep stages in a sleep session", () => {
        const session = {
            startTime: "2026-11-03T17:00:00.000Z",
            endTime: "2026-11-04T01:00:00.000Z",
            stages: [
                { startTime: "2026-11-03T17:00:00.000Z", endTime: "2026-11-03T17:20:00.000Z", stage: 2 }, // awake
                { startTime: "2026-11-03T17:20:00.000Z", endTime: "2026-11-03T20:20:00.000Z", stage: 4 }, // light
                { startTime: "2026-11-03T20:20:00.000Z", endTime: "2026-11-03T22:20:00.000Z", stage: 5 }, // deep
                { startTime: "2026-11-03T22:20:00.000Z", endTime: "2026-11-04T00:20:00.000Z", stage: 6 }, // REM
                { startTime: "2026-11-04T00:20:00.000Z", endTime: "2026-11-04T01:00:00.000Z", stage: 3 }, // out of bed
            ],
            metadata: meta("sleep-1"),
        };

        expect(sleepMinutes(session)).toBe(420);
        expect(mapHealthConnectRecord("SLEEP", session)[0]).toMatchObject({
            type: "SLEEP",
            value: 420,
            unit: "min",
            measuredAt: "2026-11-04T01:00:00.000Z",
            externalId: "hc:sleep-1",
        });
    });

    it("uses the whole session when there are no stages", () => {
        expect(
            sleepMinutes({ startTime: "2026-11-03T18:00:00.000Z", endTime: "2026-11-04T00:30:00.000Z" })
        ).toBe(390);
    });

    it("marks manually entered records as MANUAL", () => {
        expect(hcSource({ metadata: meta("x", { recordingMethod: 3 }) }, "WEIGHT").kind).toBe("MANUAL");
    });

    it("skips records without an id or with impossible values", () => {
        expect(mapHealthConnectRecord("SPO2", { time: T, percentage: 97, metadata: {} })).toEqual([]);
        expect(
            mapHealthConnectRecords("SPO2", [
                { time: T, percentage: 30, metadata: meta("low") },
                { time: T, percentage: 97, metadata: meta("ok") },
            ]).map((r) => r.externalId)
        ).toEqual(["hc:ok"]);
    });

    it("aggregates steps per day", () => {
        const readings = mapHealthConnectDailySteps([
            { startTime: "2026-11-02T00:00", endTime: "2026-11-03T00:00", result: { COUNT_TOTAL: 6500 } },
            { startTime: "2026-11-03T00:00", endTime: "2026-11-04T00:00", result: { COUNT_TOTAL: 9100 } },
        ]);

        expect(readings.map((r) => [r.externalId, r.value])).toEqual([
            ["hc:steps:2026-11-02", 6500],
            ["hc:steps:2026-11-03", 9100],
        ]);
        expect(readings[0].source).toEqual({ kind: "WEARABLE", app: "HEALTH_CONNECT" });
    });
});
