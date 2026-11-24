import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { readDateTime, readFloat, readSfloat, toDataView } from "../../src/lib/ble/ieee11073.js";
import {
    BleParseError,
    parseBatteryLevel,
    parseBloodPressureMeasurement,
    parseGlucoseMeasurement,
    parseHeartRateMeasurement,
    parsePlxContinuous,
    parsePlxSpotCheck,
    parseRacpResponse,
    parseTemperatureMeasurement,
    parseWeightMeasurement,
    racpReportAllRecords,
} from "../../src/lib/ble/parsers.js";
import { BP, DATE_2026_11_25_0930, GLUCOSE, HR, PLX, RACP_FIXTURES, TEMP, WEIGHT } from "./fixtures.js";

const NOV_25 = new Date(2026, 10, 25, 9, 30, 0);
const view = (bytes) => toDataView(bytes);

describe("IEEE-11073 numbers", () => {
    it("decodes SFLOAT with positive and negative exponents and mantissas", () => {
        assert.equal(readSfloat(view([0x94, 0x00]), 0), 148);
        assert.equal(readSfloat(view([0xa0, 0xf0]), 0), 16);
        assert.equal(readSfloat(view([0x6b, 0xf0]), 0), 10.7);
        assert.equal(readSfloat(view([0xf1, 0xff]), 0), -1.5);
        // exponent +1: 12 * 10 = 120
        assert.equal(readSfloat(view([0x0c, 0x10]), 0), 120);
    });

    it("returns null for SFLOAT special values", () => {
        for (const raw of [0x07ff, 0x0800, 0x07fe, 0x0802, 0x0801]) {
            assert.equal(readSfloat(view([raw & 0xff, raw >> 8]), 0), null, raw.toString(16));
        }
    });

    it("decodes FLOAT and its special values", () => {
        assert.equal(readFloat(view([0x6e, 0x01, 0x00, 0xff]), 0), 36.6);
        assert.equal(readFloat(view([0xf1, 0xff, 0xff, 0xff]), 0), -1.5);
        assert.equal(readFloat(view([0xff, 0xff, 0x7f, 0x00]), 0), null);
        assert.equal(readFloat(view([0x00, 0x00, 0x80, 0x00]), 0), null);
    });

    it("reads Date Time and rejects unknown or impossible dates", () => {
        assert.deepEqual(readDateTime(view(DATE_2026_11_25_0930), 0), NOV_25);
        assert.equal(readDateTime(view([0, 0, 0, 0, 0, 0, 0]), 0), null);
        assert.equal(readDateTime(view([0xea, 0x07, 2, 31, 0, 0, 0]), 0), null);
        assert.equal(readDateTime(view([0xea, 0x07, 13, 1, 0, 0, 0]), 0), null);
    });
});

describe("Heart Rate Measurement 0x2A37", () => {
    it("reads uint8 and uint16 values", () => {
        assert.equal(parseHeartRateMeasurement(HR.uint8).heartRate, 72);
        assert.equal(parseHeartRateMeasurement(HR.uint16).heartRate, 300);
        assert.equal(parseHeartRateMeasurement(HR.uint8).contactDetected, null);
    });

    it("reads contact status and RR intervals", () => {
        const parsed = parseHeartRateMeasurement(HR.contactWithRr);
        assert.equal(parsed.heartRate, 80);
        assert.equal(parsed.contactDetected, true);
        assert.deepEqual(parsed.rrIntervalsMs, [1000, 800]);
        assert.equal(parseHeartRateMeasurement(HR.noContact).contactDetected, false);
    });

    it("skips energy expended", () => {
        const parsed = parseHeartRateMeasurement(HR.energy);
        assert.equal(parsed.heartRate, 65);
        assert.equal(parsed.energyExpended, 258);
    });

    it("rejects a truncated packet", () => {
        assert.throws(() => parseHeartRateMeasurement([0x01, 0x2c]), BleParseError);
        assert.throws(() => parseHeartRateMeasurement([]), BleParseError);
    });
});

describe("Blood Pressure Measurement 0x2A35", () => {
    it("reads mmHg with time stamp and pulse", () => {
        const parsed = parseBloodPressureMeasurement(BP.withTimeAndPulse);
        assert.equal(parsed.unit, "mmHg");
        assert.equal(parsed.systolic, 148);
        assert.equal(parsed.diastolic, 92);
        assert.equal(parsed.meanArterial, 111);
        assert.equal(parsed.pulseRate, 80);
        assert.deepEqual(parsed.timestamp, NOV_25);
        assert.equal(parsed.status, null);
    });

    it("converts kPa to mmHg", () => {
        const parsed = parseBloodPressureMeasurement(BP.kpa);
        assert.equal(parsed.unit, "kPa");
        assert.equal(parsed.raw.systolic, 16);
        assert.equal(parsed.systolic, 120);
        assert.equal(parsed.diastolic, 80.3);
        assert.equal(parsed.meanArterial, 93.8);
        assert.equal(parsed.timestamp, null);
    });

    it("reads user id and measurement status", () => {
        const parsed = parseBloodPressureMeasurement(BP.withStatus);
        assert.equal(parsed.pulseRate, 72);
        assert.equal(parsed.userId, 1);
        assert.equal(parsed.status.irregularPulse, true);
        assert.equal(parsed.status.bodyMovement, false);
        assert.equal(parsed.status.pulseRateRange, "ABOVE");
    });

    it("rejects a truncated packet", () => {
        assert.throws(() => parseBloodPressureMeasurement(BP.truncated), BleParseError);
        // Flags promise a time stamp that is not there.
        assert.throws(() => parseBloodPressureMeasurement(BP.withTimeAndPulse.slice(0, 10)), BleParseError);
    });
});

describe("PLX 0x2A5E / 0x2A5F", () => {
    it("reads a spot-check", () => {
        const parsed = parsePlxSpotCheck(PLX.spotCheck87);
        assert.equal(parsed.spo2, 87);
        assert.equal(parsed.pulseRate, 80);
        assert.equal(parsed.usable, true);
    });

    it("reads time stamp and status", () => {
        const parsed = parsePlxSpotCheck(PLX.spotCheckTimed);
        assert.equal(parsed.spo2, 97);
        assert.deepEqual(parsed.timestamp, NOV_25);
        assert.equal(parsed.status.validated, true);
        assert.equal(parsed.usable, true);
    });

    it("marks questionable readings unusable and ignores an unset clock", () => {
        assert.equal(parsePlxSpotCheck(PLX.questionable).usable, false);
        assert.equal(parsePlxSpotCheck(PLX.clockNotSet).timestamp, null);
    });

    it("reads continuous measurements with the fast pair", () => {
        const parsed = parsePlxContinuous(PLX.continuousFast);
        assert.equal(parsed.spo2, 96);
        assert.equal(parsed.pulseRate, 72);
        assert.deepEqual(parsed.fast, { spo2: 95, pulseRate: 74 });
        assert.equal(parsed.slow, null);
    });

    it("flags ongoing measurements and NaN values", () => {
        assert.equal(parsePlxContinuous(PLX.continuousOngoing).usable, false);
        assert.equal(parsePlxContinuous(PLX.continuousNaN).spo2, null);
    });
});

describe("Temperature Measurement 0x2A1C", () => {
    it("reads Celsius", () => {
        const parsed = parseTemperatureMeasurement(TEMP.celsius);
        assert.equal(parsed.unit, "°C");
        assert.equal(parsed.celsius, 36.6);
    });

    it("converts Fahrenheit and reads time stamp and site", () => {
        const parsed = parseTemperatureMeasurement(TEMP.fahrenheitTimedEar);
        assert.equal(parsed.unit, "°F");
        assert.equal(parsed.raw, 101.3);
        assert.equal(parsed.celsius, 38.5);
        assert.equal(parsed.site, "EAR");
        assert.deepEqual(parsed.timestamp, NOV_25);
    });

    it("handles NaN and negative values", () => {
        assert.equal(parseTemperatureMeasurement(TEMP.nan).celsius, null);
        assert.equal(parseTemperatureMeasurement(TEMP.negative).celsius, -1.5);
    });
});

describe("Weight Measurement 0x2A9D", () => {
    it("reads SI weight at 0.005 kg resolution", () => {
        const parsed = parseWeightMeasurement(WEIGHT.kg);
        assert.equal(parsed.unit, "kg");
        assert.equal(parsed.kg, 70.5);
    });

    it("converts imperial pounds (0.01 lb) to kg", () => {
        const parsed = parseWeightMeasurement(WEIGHT.lbTimed);
        assert.equal(parsed.unit, "lb");
        assert.equal(parsed.raw, 154.32);
        assert.equal(parsed.kg, 70);
        assert.deepEqual(parsed.timestamp, NOV_25);
    });

    it("reads user, BMI and height", () => {
        const parsed = parseWeightMeasurement(WEIGHT.withBmi);
        assert.equal(parsed.userId, 2);
        assert.equal(parsed.bmi, 22.4);
        assert.equal(parsed.heightM, 1.75);
    });

    it("reports an unsuccessful measurement", () => {
        const parsed = parseWeightMeasurement(WEIGHT.unsuccessful);
        assert.equal(parsed.unsuccessful, true);
        assert.equal(parsed.kg, null);
    });
});

describe("Glucose Measurement 0x2A18", () => {
    it("converts kg/L to mg/dL and applies the time offset", () => {
        const parsed = parseGlucoseMeasurement(GLUCOSE.kgPerL);
        assert.equal(parsed.sequenceNumber, 5);
        assert.equal(parsed.unit, "kg/L");
        assert.equal(parsed.mgDl, 110);
        assert.equal(parsed.sampleType, "CAPILLARY_WHOLE_BLOOD");
        assert.equal(parsed.sampleLocation, "FINGER");
        assert.deepEqual(parsed.timestamp, new Date(NOV_25.getTime() + 5 * 60000));
        assert.equal(parsed.usable, true);
    });

    it("converts mol/L to mg/dL", () => {
        const parsed = parseGlucoseMeasurement(GLUCOSE.molPerL);
        assert.equal(parsed.unit, "mol/L");
        assert.equal(parsed.raw, 0.0061);
        assert.equal(parsed.mgDl, 110);
        assert.equal(parsed.sampleType, "CAPILLARY_PLASMA");
    });

    it("never uses control solution or out-of-range results", () => {
        assert.equal(parseGlucoseMeasurement(GLUCOSE.controlSolution).usable, false);
        const tooHigh = parseGlucoseMeasurement(GLUCOSE.tooHigh);
        assert.equal(tooHigh.status.resultTooHigh, true);
        assert.equal(tooHigh.usable, false);
    });

    it("has no time stamp when the base time is unknown", () => {
        assert.equal(parseGlucoseMeasurement(GLUCOSE.noTime).timestamp, null);
    });
});

describe("Record Access Control Point 0x2A52 and battery", () => {
    it("builds the report-all command", () => {
        assert.deepEqual([...racpReportAllRecords()], [0x01, 0x01]);
    });

    it("parses responses", () => {
        assert.equal(parseRacpResponse(RACP_FIXTURES.success).result, "SUCCESS");
        assert.equal(parseRacpResponse(RACP_FIXTURES.noRecords).result, "NO_RECORDS_FOUND");
        assert.equal(parseRacpResponse(RACP_FIXTURES.count).count, 12);
    });

    it("reads battery level", () => {
        assert.equal(parseBatteryLevel([85]), 85);
        assert.equal(parseBatteryLevel([200]), null);
    });
});
