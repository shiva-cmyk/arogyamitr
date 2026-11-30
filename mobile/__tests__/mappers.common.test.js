import {
    classifySourceKind,
    fahrenheitToCelsius,
    isPlausible,
    localDayKey,
    makeReading,
    mapDailySteps,
    thinHeartRateSamples,
    toCelsius,
    toKilograms,
    toMgPerDl,
    toPercent,
} from "../src/health/mappers/common";

describe("unit conversion", () => {
    it("converts Fahrenheit to Celsius in every input shape", () => {
        expect(fahrenheitToCelsius(98.6)).toBeCloseTo(37, 5);
        expect(toCelsius(100.4, "degF")).toBeCloseTo(38, 5);
        expect(toCelsius({ value: 212, unit: "fahrenheit" })).toBeCloseTo(100, 5);
        expect(toCelsius({ inFahrenheit: 98.6, inCelsius: 37 })).toBe(37);
        expect(toCelsius({ inFahrenheit: 98.6 })).toBeCloseTo(37, 5);
        expect(toCelsius(36.8, "degC")).toBe(36.8);
        expect(toCelsius(null)).toBeNull();
    });

    it("converts pounds and grams to kilograms", () => {
        expect(toKilograms(154, "lb")).toBeCloseTo(69.853, 3);
        expect(toKilograms({ value: 70000, unit: "grams" })).toBeCloseTo(70, 5);
        expect(toKilograms({ inPounds: 220.462 })).toBeCloseTo(100, 2);
        expect(toKilograms({ inKilograms: 72.5, inPounds: 159.8 })).toBe(72.5);
        expect(toKilograms(70)).toBe(70);
        expect(toKilograms(70, "furlongs")).toBeNull();
    });

    it("converts mmol/L glucose to mg/dL with the factor 18.0", () => {
        expect(toMgPerDl(5.5, "mmol/L")).toBeCloseTo(99, 5);
        expect(toMgPerDl(7, "mmol<180.1558800000541>/L")).toBeCloseTo(126, 5);
        expect(toMgPerDl({ value: 10, unit: "millimolesPerLiter" })).toBeCloseTo(180, 5);
        expect(toMgPerDl({ inMillimolesPerLiter: 4, inMilligramsPerDeciliter: 72.06 })).toBe(72.06);
        expect(toMgPerDl({ inMillimolesPerLiter: 4 })).toBeCloseTo(72, 5);
        expect(toMgPerDl(110, "mg/dL")).toBe(110);
        expect(toMgPerDl(5, "g/L")).toBeNull();
    });

    it("turns SpO2 fractions into percentages", () => {
        expect(toPercent(0.97)).toBeCloseTo(97, 5);
        expect(toPercent(96)).toBe(96);
        expect(toPercent(undefined)).toBeNull();
    });
});

describe("source kind", () => {
    it("marks hand-entered values as MANUAL", () => {
        expect(classifySourceKind({ vitalType: "HEART_RATE", deviceType: "watch", manual: true })).toBe("MANUAL");
    });

    it("marks watches, rings and bands as WEARABLE", () => {
        expect(classifySourceKind({ vitalType: "BLOOD_PRESSURE", deviceType: "watch" })).toBe("WEARABLE");
        expect(classifySourceKind({ vitalType: "SPO2", deviceType: "ring" })).toBe("WEARABLE");
    });

    it("marks BP, glucose, temperature and weight from other devices as CLINICAL_DEVICE", () => {
        for (const vitalType of ["BLOOD_PRESSURE", "BLOOD_GLUCOSE", "TEMPERATURE", "WEIGHT"]) {
            expect(classifySourceKind({ vitalType, deviceType: "unknown" })).toBe("CLINICAL_DEVICE");
        }
        expect(classifySourceKind({ vitalType: "WEIGHT", deviceType: "scale" })).toBe("CLINICAL_DEVICE");
    });

    it("defaults other measurements to WEARABLE", () => {
        expect(classifySourceKind({ vitalType: "HEART_RATE", deviceType: "unknown" })).toBe("WEARABLE");
    });
});

describe("makeReading", () => {
    const base = {
        measuredAt: "2026-11-04T10:00:00.000Z",
        kind: "WEARABLE",
        app: "HEALTH_CONNECT",
        externalId: "hc:1",
    };

    it("builds the backend shape with the canonical unit", () => {
        expect(makeReading({ ...base, type: "TEMPERATURE", value: 37.04, device: "Thermo" })).toEqual({
            type: "TEMPERATURE",
            unit: "°C",
            value: 37,
            measuredAt: "2026-11-04T10:00:00.000Z",
            source: { kind: "WEARABLE", app: "HEALTH_CONNECT", device: "Thermo" },
            externalId: "hc:1",
        });
    });

    it("drops readings the server would reject", () => {
        expect(makeReading({ ...base, type: "SPO2", value: 0.97 })).toBeNull();
        expect(makeReading({ ...base, type: "HEART_RATE", value: 400 })).toBeNull();
        expect(makeReading({ ...base, type: "BLOOD_PRESSURE", systolic: 80, diastolic: 90 })).toBeNull();
        expect(makeReading({ ...base, type: "NOT_A_TYPE", value: 1 })).toBeNull();
        expect(makeReading({ ...base, type: "HEART_RATE", value: 70, externalId: undefined })).toBeNull();
        expect(makeReading({ ...base, type: "HEART_RATE", value: 70, measuredAt: "garbage" })).toBeNull();
    });

    it("checks plausibility like the backend", () => {
        expect(isPlausible({ type: "STEPS", value: 100001, measuredAt: "x" })).toBe(false);
        expect(isPlausible({ type: "SLEEP", value: 480, measuredAt: "x" })).toBe(true);
    });
});

describe("daily steps", () => {
    it("emits one reading per day at local noon with a per-day externalId", () => {
        const readings = mapDailySteps(
            [
                { start: new Date(2026, 10, 3), count: 8123 },
                { start: new Date(2026, 10, 4), count: 0 },
            ],
            "HEALTH_CONNECT",
            "hc"
        );

        expect(readings).toHaveLength(1);
        expect(readings[0]).toMatchObject({
            type: "STEPS",
            value: 8123,
            unit: "steps",
            externalId: "hc:steps:2026-11-03",
            source: { kind: "WEARABLE", app: "HEALTH_CONNECT" },
        });
        expect(new Date(readings[0].measuredAt).getHours()).toBe(12);
        expect(localDayKey(readings[0].measuredAt)).toBe("2026-11-03");
    });
});

describe("heart-rate thinning", () => {
    it("keeps the most extreme sample per minute", () => {
        const at = (s) => new Date(Date.UTC(2026, 10, 4, 10, 0, s)).toISOString();
        const kept = thinHeartRateSamples([
            { time: at(0), bpm: 72 },
            { time: at(20), bpm: 131 },
            { time: at(40), bpm: 75 },
            { time: at(65), bpm: 48 },
            { time: at(70), bpm: 66 },
        ]);

        expect(kept.map((s) => s.bpm)).toEqual([131, 48]);
    });
});
