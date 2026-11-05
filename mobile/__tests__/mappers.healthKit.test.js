import {
    HK_QUANTITY_TYPES,
    hkSource,
    mapHealthKitDailySteps,
    mapHealthKitQuantitySamples,
    mapHealthKitSleep,
    pairBloodPressure,
} from "../src/health/mappers/healthKit";

const watchSource = {
    source: { name: "Priya's Apple Watch", bundleIdentifier: "com.apple.health.ABC" },
    productType: "Watch7,1",
    operatingSystemVersion: "11.0",
};
const cuffSource = {
    source: { name: "OMRON connect", bundleIdentifier: "jp.co.omron.healthcare" },
    operatingSystemVersion: "18.0",
};

const sample = (uuid, quantity, unit, startDate, extra = {}) => ({
    uuid,
    quantity,
    unit,
    startDate: new Date(startDate),
    endDate: new Date(startDate),
    sourceRevision: watchSource,
    device: { name: "Apple Watch", manufacturer: "Apple Inc.", model: "Watch" },
    metadata: {},
    ...extra,
});

describe("HealthKit mapper", () => {
    it("maps quantity samples with uuid externalIds", () => {
        const [reading] = mapHealthKitQuantitySamples("RESTING_HEART_RATE", [
            sample("U1", 57, "count/min", "2026-11-04T01:00:00Z"),
        ]);

        expect(reading).toEqual({
            type: "RESTING_HEART_RATE",
            unit: "bpm",
            value: 57,
            measuredAt: "2026-11-04T01:00:00.000Z",
            source: { kind: "WEARABLE", app: "HEALTHKIT", device: "Apple Inc. Apple Watch" },
            externalId: "hk:U1",
        });
    });

    it("converts SpO2 fractions, Fahrenheit, pounds and mmol/L", () => {
        const at = "2026-11-04T02:00:00Z";
        expect(mapHealthKitQuantitySamples("SPO2", [sample("s", 0.96, "%", at)])[0].value).toBe(96);
        expect(mapHealthKitQuantitySamples("TEMPERATURE", [sample("t", 99.5, "degF", at)])[0].value).toBe(37.5);
        expect(mapHealthKitQuantitySamples("WEIGHT", [sample("w", 150, "lb", at)])[0].value).toBe(68);
        expect(
            mapHealthKitQuantitySamples("BLOOD_GLUCOSE", [sample("g", 5.4, "mmol<180.1558800000541>/L", at)])[0]
                .value
        ).toBe(97);
        expect(mapHealthKitQuantitySamples("HRV", [sample("h", 48.26, "ms", at)])[0]).toMatchObject({
            type: "HRV",
            value: 48.3,
            unit: "ms",
        });
        expect(mapHealthKitQuantitySamples("RESPIRATORY_RATE", [sample("r", 16, "count/min", at)])[0]).toMatchObject({
            unit: "breaths/min",
        });
    });

    it("thins heart rate to one sample per minute", () => {
        const readings = mapHealthKitQuantitySamples("HEART_RATE", [
            sample("a", 80, "count/min", "2026-11-04T03:00:05Z"),
            sample("b", 150, "count/min", "2026-11-04T03:00:30Z"),
            sample("c", 72, "count/min", "2026-11-04T03:01:10Z"),
        ]);

        expect(readings.map((r) => r.externalId)).toEqual(["hk:b", "hk:c"]);
    });

    it("pairs systolic and diastolic samples taken together", () => {
        const at = "2026-11-04T03:30:00Z";
        const systolic = [
            sample("SYS-1", 142, "mmHg", at, { sourceRevision: cuffSource, device: undefined }),
            sample("SYS-2", 120, "mmHg", "2026-11-04T05:00:00Z", { sourceRevision: cuffSource, device: undefined }),
        ];
        const diastolic = [
            sample("DIA-1", 91, "mmHg", "2026-11-04T03:30:00.400Z", { sourceRevision: cuffSource, device: undefined }),
            // Same time, different app: must not pair with SYS-2.
            sample("DIA-X", 70, "mmHg", "2026-11-04T05:00:00Z"),
        ];

        expect(pairBloodPressure(systolic, diastolic)).toEqual([
            {
                type: "BLOOD_PRESSURE",
                unit: "mmHg",
                systolic: 142,
                diastolic: 91,
                measuredAt: "2026-11-04T03:30:00.000Z",
                source: { kind: "CLINICAL_DEVICE", app: "HEALTHKIT", device: "OMRON connect" },
                externalId: "hk:SYS-1",
            },
        ]);
    });

    it("reports user-entered samples as MANUAL", () => {
        expect(
            hkSource(sample("m", 70, "kg", "2026-11-04T03:00:00Z", { metadata: { HKWasUserEntered: true } }), "WEIGHT")
                .kind
        ).toBe("MANUAL");
    });

    it("maps asleep sleep segments to minutes and ignores in-bed and awake", () => {
        const segment = (uuid, value, start, end) => ({
            uuid,
            value,
            startDate: new Date(start),
            endDate: new Date(end),
            sourceRevision: watchSource,
            metadata: {},
        });

        const readings = mapHealthKitSleep([
            segment("inbed", 0, "2026-11-03T16:30:00Z", "2026-11-04T01:00:00Z"),
            segment("core", 3, "2026-11-03T17:00:00Z", "2026-11-03T19:30:00Z"),
            segment("awake", 2, "2026-11-03T19:30:00Z", "2026-11-03T19:40:00Z"),
            segment("deep", 4, "2026-11-03T19:40:00Z", "2026-11-03T20:40:00Z"),
        ]);

        expect(readings.map((r) => [r.externalId, r.value, r.unit])).toEqual([
            ["hk:core", 150, "min"],
            ["hk:deep", 60, "min"],
        ]);
    });

    it("aggregates steps per day from statistics", () => {
        const readings = mapHealthKitDailySteps([
            { startDate: new Date(2026, 10, 3), endDate: new Date(2026, 10, 4), sumQuantity: { quantity: 7012, unit: "count" }, sources: [] },
            { startDate: new Date(2026, 10, 4), endDate: new Date(2026, 10, 5), sources: [] },
        ]);

        expect(readings).toHaveLength(1);
        expect(readings[0]).toMatchObject({ type: "STEPS", value: 7012, externalId: "hk:steps:2026-11-03" });
    });

    it("asks HealthKit for canonical units", () => {
        expect(HK_QUANTITY_TYPES.TEMPERATURE.unit).toBe("degC");
        expect(HK_QUANTITY_TYPES.BLOOD_GLUCOSE.unit).toBe("mg/dL");
        expect(HK_QUANTITY_TYPES.WEIGHT.unit).toBe("kg");
    });
});
