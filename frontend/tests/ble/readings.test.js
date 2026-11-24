import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
    parseBloodPressureMeasurement,
    parseGlucoseMeasurement,
    parseHeartRateMeasurement,
    parsePlxSpotCheck,
    parseTemperatureMeasurement,
    parseWeightMeasurement,
} from "../../src/lib/ble/parsers.js";
import { CHARACTERISTICS, requestOptionsFor } from "../../src/lib/ble/profiles.js";
import {
    MinuteBuffer,
    externalIdFor,
    plausibleTime,
    readingsFrom,
    thinPerMinute,
    toUploadReadings,
} from "../../src/lib/ble/readings.js";
import { BP, GLUCOSE, HR, PLX, TEMP, WEIGHT } from "./fixtures.js";

// The fixtures' device time is 2026-11-25 09:30 local; "now" is 10 min later.
const NOW = new Date(2026, 10, 25, 9, 40, 0);
const options = { deviceName: "Omron BP7000", now: NOW };

describe("readingsFrom", () => {
    it("maps BP 148/92 with pulse to two clinical-device readings at the device time", () => {
        const readings = readingsFrom("BLOOD_PRESSURE", CHARACTERISTICS.BLOOD_PRESSURE_MEASUREMENT, parseBloodPressureMeasurement(BP.withTimeAndPulse), options);
        const at = new Date(2026, 10, 25, 9, 30, 0).toISOString();

        assert.deepEqual(readings, [
            { type: "BLOOD_PRESSURE", systolic: 148, diastolic: 92, measuredAt: at, source: { kind: "CLINICAL_DEVICE", app: "WEB_BLUETOOTH", device: "Omron BP7000" } },
            { type: "HEART_RATE", value: 80, measuredAt: at, source: { kind: "CLINICAL_DEVICE", app: "WEB_BLUETOOTH", device: "Omron BP7000" } },
        ]);
    });

    it("uses now when the device clock is in the future or has no time", () => {
        const early = new Date(2026, 10, 25, 9, 0, 0);
        const readings = readingsFrom("BLOOD_PRESSURE", CHARACTERISTICS.BLOOD_PRESSURE_MEASUREMENT, parseBloodPressureMeasurement(BP.withTimeAndPulse), { now: early });
        assert.equal(readings[0].measuredAt, early.toISOString());

        const kpa = readingsFrom("BLOOD_PRESSURE", CHARACTERISTICS.BLOOD_PRESSURE_MEASUREMENT, parseBloodPressureMeasurement(BP.kpa), options);
        assert.equal(kpa[0].measuredAt, NOW.toISOString());
        assert.equal(kpa[0].systolic, 120);
        assert.equal(kpa[0].diastolic, 80);
        assert.equal(kpa.length, 1);
        assert.equal(kpa[0].source.device, "Omron BP7000");
    });

    it("maps SpO2 87 and its pulse", () => {
        const readings = readingsFrom("PULSE_OXIMETER", CHARACTERISTICS.PLX_SPOT_CHECK, parsePlxSpotCheck(PLX.spotCheck87), options);
        assert.deepEqual(readings.map((r) => [r.type, r.value, r.source.kind]), [
            ["SPO2", 87, "CLINICAL_DEVICE"],
            ["HEART_RATE", 80, "CLINICAL_DEVICE"],
        ]);
    });

    it("drops unusable oximeter readings", () => {
        assert.deepEqual(readingsFrom("PULSE_OXIMETER", CHARACTERISTICS.PLX_SPOT_CHECK, parsePlxSpotCheck(PLX.questionable), options), []);
    });

    it("labels heart-rate straps as wearables and skips no-contact packets", () => {
        const readings = readingsFrom("HEART_RATE", CHARACTERISTICS.HEART_RATE_MEASUREMENT, parseHeartRateMeasurement(HR.contactWithRr), { deviceName: "Polar H10", now: NOW });
        assert.deepEqual(readings, [{ type: "HEART_RATE", value: 80, measuredAt: NOW.toISOString(), source: { kind: "WEARABLE", app: "WEB_BLUETOOTH", device: "Polar H10" } }]);
        assert.deepEqual(readingsFrom("HEART_RATE", CHARACTERISTICS.HEART_RATE_MEASUREMENT, parseHeartRateMeasurement(HR.noContact), options), []);
    });

    it("maps temperature in °C, weight in kg and glucose in mg/dL", () => {
        const [temp] = readingsFrom("THERMOMETER", CHARACTERISTICS.TEMPERATURE_MEASUREMENT, parseTemperatureMeasurement(TEMP.fahrenheitTimedEar), options);
        assert.equal(temp.type, "TEMPERATURE");
        assert.equal(temp.value, 38.5);

        const [weight] = readingsFrom("SCALE", CHARACTERISTICS.WEIGHT_MEASUREMENT, parseWeightMeasurement(WEIGHT.lbTimed), options);
        assert.equal(weight.value, 70);

        const [glucose] = readingsFrom("GLUCOSE", CHARACTERISTICS.GLUCOSE_MEASUREMENT, parseGlucoseMeasurement(GLUCOSE.kgPerL), options);
        assert.equal(glucose.type, "BLOOD_GLUCOSE");
        assert.equal(glucose.value, 110);
        assert.equal(glucose.sequenceNumber, 5);
        assert.equal(glucose.measuredAt, new Date(2026, 10, 25, 9, 35, 0).toISOString());
    });

    it("skips glucose records without a believable time and control solution", () => {
        assert.deepEqual(readingsFrom("GLUCOSE", CHARACTERISTICS.GLUCOSE_MEASUREMENT, parseGlucoseMeasurement(GLUCOSE.noTime), options), []);
        assert.deepEqual(readingsFrom("GLUCOSE", CHARACTERISTICS.GLUCOSE_MEASUREMENT, parseGlucoseMeasurement(GLUCOSE.controlSolution), options), []);
    });

    it("judges device times", () => {
        assert.equal(plausibleTime(new Date(NOW.getTime() + 60000), NOW)?.getTime(), NOW.getTime() + 60000);
        assert.equal(plausibleTime(new Date(NOW.getTime() + 10 * 60000), NOW), null);
        assert.equal(plausibleTime(new Date(2020, 0, 1), NOW), null);
        assert.equal(plausibleTime(null, NOW), null);
    });
});

describe("thinning", () => {
    const hr = (value, second, minute = 0) => ({
        type: "HEART_RATE",
        value,
        measuredAt: new Date(Date.UTC(2026, 10, 25, 4, minute, second)).toISOString(),
        source: { kind: "WEARABLE" },
    });

    it("keeps the most extreme heart rate per minute", () => {
        const thinned = thinPerMinute([hr(72, 1), hr(150, 20), hr(75, 40), hr(66, 5, 1), hr(38, 30, 1)]);
        assert.deepEqual(thinned.map((r) => r.value), [150, 38]);
    });

    it("keeps the lowest SpO2 per minute", () => {
        const spo2 = (value, second) => ({ type: "SPO2", value, measuredAt: new Date(Date.UTC(2026, 10, 25, 4, 0, second)).toISOString() });
        assert.deepEqual(thinPerMinute([spo2(97, 1), spo2(89, 2), spo2(95, 3)]).map((r) => r.value), [89]);
    });

    it("releases only completed minutes", () => {
        const buffer = new MinuteBuffer();
        buffer.add([hr(80, 10), hr(90, 50), hr(70, 5, 1)]);
        const done = buffer.takeCompleted(new Date(Date.UTC(2026, 10, 25, 4, 1, 30)));
        assert.deepEqual(done.map((r) => r.value), [90]);
        assert.equal(buffer.size, 1);
        assert.deepEqual(buffer.takeAll().map((r) => r.value), [70]);
        assert.equal(buffer.size, 0);
    });
});

describe("externalId", () => {
    const reading = { type: "SPO2", value: 87, measuredAt: NOW.toISOString(), source: { kind: "CLINICAL_DEVICE" } };

    it("is stable for the same reading and device", async () => {
        const a = await externalIdFor(reading, "device-1");
        assert.equal(a, await externalIdFor({ ...reading }, "device-1"));
        assert.match(a, /^ble:[0-9a-f]{48}$/);
    });

    it("differs by device, value, time and sequence number", async () => {
        const base = await externalIdFor(reading, "device-1");
        assert.notEqual(base, await externalIdFor(reading, "device-2"));
        assert.notEqual(base, await externalIdFor({ ...reading, value: 88 }, "device-1"));
        assert.notEqual(base, await externalIdFor({ ...reading, measuredAt: new Date(NOW.getTime() + 1000).toISOString() }, "device-1"));
        assert.notEqual(base, await externalIdFor({ ...reading, sequenceNumber: 3 }, "device-1"));
    });

    it("prepares upload readings without helper fields", async () => {
        const [upload] = await toUploadReadings([{ ...reading, sequenceNumber: 4 }], "d");
        assert.equal(upload.sequenceNumber, undefined);
        assert.ok(upload.externalId);
    });
});

describe("profiles", () => {
    it("filters the chooser by the standard service and asks for battery", () => {
        assert.deepEqual(requestOptionsFor("PULSE_OXIMETER"), { filters: [{ services: [0x1822] }], optionalServices: [0x180f] });
        assert.throws(() => requestOptionsFor("TOASTER"));
    });
});
