// Parsers for the Bluetooth SIG GATT health characteristics, written from
// the GATT Specification Supplement (characteristic layouts and flag bits)
// and the profile specifications (HRS, BLS, PLXS, HTS, WSS, GLS).
//
// Each parser takes the characteristic value (DataView/ArrayBuffer/bytes)
// and returns a plain object in the device's own units plus a normalised
// value in our canonical unit (mmHg, °C, kg, mg/dL). Truncated or malformed
// packets throw BleParseError. Pure: no browser APIs.
import { readDateTime, readFloat, readSfloat, toDataView } from "./ieee11073.js";

export class BleParseError extends Error {
    constructor(message) {
        super(message);
        this.name = "BleParseError";
    }
}

const need = (view, offset, bytes, what) => {
    if (offset + bytes > view.byteLength) {
        throw new BleParseError(`${what}: packet too short (${view.byteLength} bytes)`);
    }
};

const bit = (value, n) => (value & (1 << n)) !== 0;

const round = (value, decimals) =>
    value === null ? null : Number(value.toFixed(decimals));

// 1 kPa = 7.50062 mmHg.
export const KPA_TO_MMHG = 7.500617;
export const LB_TO_KG = 0.45359237;

// ---------- Heart Rate Measurement (0x2A37, Heart Rate service 0x180D) ----------
// Flags: bit0 value format (0 uint8, 1 uint16); bit1 contact detected;
// bit2 contact detection supported; bit3 energy expended present (uint16,
// kJ); bit4 RR-intervals present (uint16 each, 1/1024 s).
export const parseHeartRateMeasurement = (value) => {
    const view = toDataView(value);
    need(view, 0, 1, "Heart rate");
    const flags = view.getUint8(0);
    let offset = 1;

    let heartRate;
    if (bit(flags, 0)) {
        need(view, offset, 2, "Heart rate");
        heartRate = view.getUint16(offset, true);
        offset += 2;
    } else {
        need(view, offset, 1, "Heart rate");
        heartRate = view.getUint8(offset);
        offset += 1;
    }

    const contactSupported = bit(flags, 2);
    const contactDetected = contactSupported ? bit(flags, 1) : null;

    let energyExpended = null;
    if (bit(flags, 3)) {
        need(view, offset, 2, "Heart rate energy");
        energyExpended = view.getUint16(offset, true);
        offset += 2;
    }

    const rrIntervalsMs = [];
    if (bit(flags, 4)) {
        while (offset + 2 <= view.byteLength) {
            rrIntervalsMs.push(Math.round((view.getUint16(offset, true) / 1024) * 1000));
            offset += 2;
        }
    }

    return { heartRate, contactDetected, energyExpended, rrIntervalsMs };
};

// ---------- Blood Pressure Measurement (0x2A35, service 0x1810) ----------
// Flags: bit0 units (0 mmHg, 1 kPa); bit1 time stamp; bit2 pulse rate;
// bit3 user id; bit4 measurement status.
// Fields: systolic, diastolic, mean arterial pressure (SFLOAT each),
// [time stamp 7], [pulse rate SFLOAT], [user id uint8], [status uint16].
const BP_STATUS = {
    bodyMovement: 0,
    cuffTooLoose: 1,
    irregularPulse: 2,
    improperPosition: 5,
};

export const parseBloodPressureMeasurement = (value) => {
    const view = toDataView(value);
    need(view, 0, 7, "Blood pressure");
    const flags = view.getUint8(0);
    const unit = bit(flags, 0) ? "kPa" : "mmHg";
    const factor = unit === "kPa" ? KPA_TO_MMHG : 1;

    const systolic = readSfloat(view, 1);
    const diastolic = readSfloat(view, 3);
    const meanArterial = readSfloat(view, 5);
    let offset = 7;

    let timestamp = null;
    if (bit(flags, 1)) {
        need(view, offset, 7, "Blood pressure time stamp");
        timestamp = readDateTime(view, offset);
        offset += 7;
    }

    let pulseRate = null;
    if (bit(flags, 2)) {
        need(view, offset, 2, "Blood pressure pulse");
        pulseRate = readSfloat(view, offset);
        offset += 2;
    }

    let userId = null;
    if (bit(flags, 3)) {
        need(view, offset, 1, "Blood pressure user");
        userId = view.getUint8(offset);
        // 0xFF = unknown user.
        if (userId === 0xff) userId = null;
        offset += 1;
    }

    let status = null;
    if (bit(flags, 4)) {
        need(view, offset, 2, "Blood pressure status");
        const raw = view.getUint16(offset, true);
        const pulseRange = (raw >> 3) & 0b11;
        status = {
            ...Object.fromEntries(Object.entries(BP_STATUS).map(([name, n]) => [name, bit(raw, n)])),
            // 0 within range, 1 above upper limit, 2 below lower limit.
            pulseRateRange: ["WITHIN", "ABOVE", "BELOW", "RESERVED"][pulseRange],
        };
    }

    const toMmHg = (v) => (v === null ? null : round(v * factor, 1));

    return {
        unit,
        raw: { systolic, diastolic, meanArterial },
        systolic: toMmHg(systolic),
        diastolic: toMmHg(diastolic),
        meanArterial: toMmHg(meanArterial),
        timestamp,
        pulseRate,
        userId,
        status,
    };
};

// ---------- PLX (Pulse Oximeter service 0x1822) ----------
// Measurement Status (uint16) bits 5-15; readings flagged as ongoing,
// unavailable, questionable, invalid, demo or test data are not real
// patient measurements.
const PLX_MEASUREMENT_STATUS = {
    measurementOngoing: 5,
    earlyEstimate: 6,
    validated: 7,
    fullyQualified: 8,
    fromStorage: 9,
    demonstration: 10,
    testing: 11,
    calibrationOngoing: 12,
    unavailable: 13,
    questionable: 14,
    invalid: 15,
};

const plxStatus = (raw) =>
    Object.fromEntries(Object.entries(PLX_MEASUREMENT_STATUS).map(([name, n]) => [name, bit(raw, n)]));

export const isPlxReadingUsable = (status) =>
    !status ||
    !(
        status.measurementOngoing ||
        status.demonstration ||
        status.testing ||
        status.calibrationOngoing ||
        status.unavailable ||
        status.questionable ||
        status.invalid
    );

// PLX Spot-Check Measurement (0x2A5E).
// Flags: bit0 time stamp; bit1 measurement status; bit2 device and sensor
// status (uint24); bit3 pulse amplitude index; bit4 device clock not set.
// Fields: SpO2 (SFLOAT, %), PR (SFLOAT, bpm), [time stamp 7],
// [measurement status uint16], [device & sensor status uint24], [PAI SFLOAT].
export const parsePlxSpotCheck = (value) => {
    const view = toDataView(value);
    need(view, 0, 5, "PLX spot-check");
    const flags = view.getUint8(0);
    const spo2 = readSfloat(view, 1);
    const pulseRate = readSfloat(view, 3);
    let offset = 5;

    let timestamp = null;
    if (bit(flags, 0)) {
        need(view, offset, 7, "PLX time stamp");
        timestamp = readDateTime(view, offset);
        offset += 7;
    }

    // The device says its clock is wrong: ignore the time stamp.
    if (bit(flags, 4)) timestamp = null;

    let status = null;
    if (bit(flags, 1)) {
        need(view, offset, 2, "PLX status");
        status = plxStatus(view.getUint16(offset, true));
        offset += 2;
    }

    let deviceStatus = null;
    if (bit(flags, 2)) {
        need(view, offset, 3, "PLX device status");
        deviceStatus = view.getUint16(offset, true) | (view.getUint8(offset + 2) << 16);
        offset += 3;
    }

    let pulseAmplitudeIndex = null;
    if (bit(flags, 3)) {
        need(view, offset, 2, "PLX PAI");
        pulseAmplitudeIndex = readSfloat(view, offset);
    }

    return { spo2, pulseRate, timestamp, status, deviceStatus, pulseAmplitudeIndex, usable: isPlxReadingUsable(status) };
};

// PLX Continuous Measurement (0x2A5F).
// Flags: bit0 SpO2PR-Fast; bit1 SpO2PR-Slow; bit2 measurement status;
// bit3 device and sensor status; bit4 pulse amplitude index.
// Fields: SpO2PR-Normal (SpO2, PR as SFLOAT), [Fast pair], [Slow pair],
// [measurement status uint16], [device & sensor status uint24], [PAI].
export const parsePlxContinuous = (value) => {
    const view = toDataView(value);
    need(view, 0, 5, "PLX continuous");
    const flags = view.getUint8(0);
    const spo2 = readSfloat(view, 1);
    const pulseRate = readSfloat(view, 3);
    let offset = 5;

    const pair = (what) => {
        need(view, offset, 4, what);
        const result = { spo2: readSfloat(view, offset), pulseRate: readSfloat(view, offset + 2) };
        offset += 4;
        return result;
    };

    const fast = bit(flags, 0) ? pair("PLX fast") : null;
    const slow = bit(flags, 1) ? pair("PLX slow") : null;

    let status = null;
    if (bit(flags, 2)) {
        need(view, offset, 2, "PLX status");
        status = plxStatus(view.getUint16(offset, true));
        offset += 2;
    }

    let deviceStatus = null;
    if (bit(flags, 3)) {
        need(view, offset, 3, "PLX device status");
        deviceStatus = view.getUint16(offset, true) | (view.getUint8(offset + 2) << 16);
        offset += 3;
    }

    let pulseAmplitudeIndex = null;
    if (bit(flags, 4)) {
        need(view, offset, 2, "PLX PAI");
        pulseAmplitudeIndex = readSfloat(view, offset);
        offset += 2;
    }

    return { spo2, pulseRate, fast, slow, status, deviceStatus, pulseAmplitudeIndex, usable: isPlxReadingUsable(status) };
};

// ---------- Temperature Measurement (0x2A1C, Health Thermometer 0x1809) ----------
// Flags: bit0 units (0 °C, 1 °F); bit1 time stamp; bit2 temperature type.
// Fields: temperature (FLOAT), [time stamp 7], [type uint8].
const TEMPERATURE_TYPES = {
    1: "ARMPIT",
    2: "BODY",
    3: "EAR",
    4: "FINGER",
    5: "GASTROINTESTINAL",
    6: "MOUTH",
    7: "RECTUM",
    8: "TOE",
    9: "TYMPANUM",
};

export const parseTemperatureMeasurement = (value) => {
    const view = toDataView(value);
    need(view, 0, 5, "Temperature");
    const flags = view.getUint8(0);
    const unit = bit(flags, 0) ? "°F" : "°C";
    const raw = readFloat(view, 1);
    let offset = 5;

    let timestamp = null;
    if (bit(flags, 1)) {
        need(view, offset, 7, "Temperature time stamp");
        timestamp = readDateTime(view, offset);
        offset += 7;
    }

    let site = null;
    if (bit(flags, 2)) {
        need(view, offset, 1, "Temperature type");
        site = TEMPERATURE_TYPES[view.getUint8(offset)] || null;
    }

    const celsius = raw === null ? null : round(unit === "°F" ? ((raw - 32) * 5) / 9 : raw, 2);

    return { unit, raw, celsius, timestamp, site };
};

// ---------- Weight Measurement (0x2A9D, Weight Scale 0x181D) ----------
// Flags: bit0 units (0 SI: kg and m, 1 imperial: lb and in); bit1 time
// stamp; bit2 user id; bit3 BMI and height.
// Weight is uint16 with resolution 0.005 kg (SI) or 0.01 lb (imperial);
// 0xFFFF means the measurement was unsuccessful.
export const parseWeightMeasurement = (value) => {
    const view = toDataView(value);
    need(view, 0, 3, "Weight");
    const flags = view.getUint8(0);
    const imperial = bit(flags, 0);
    const rawWeight = view.getUint16(1, true);
    let offset = 3;

    let timestamp = null;
    if (bit(flags, 1)) {
        need(view, offset, 7, "Weight time stamp");
        timestamp = readDateTime(view, offset);
        offset += 7;
    }

    let userId = null;
    if (bit(flags, 2)) {
        need(view, offset, 1, "Weight user");
        userId = view.getUint8(offset);
        if (userId === 0xff) userId = null;
        offset += 1;
    }

    let bmi = null;
    let heightM = null;
    if (bit(flags, 3)) {
        need(view, offset, 4, "Weight BMI");
        bmi = round(view.getUint16(offset, true) * 0.1, 1);
        const rawHeight = view.getUint16(offset + 2, true);
        heightM = round(imperial ? rawHeight * 0.1 * 0.0254 : rawHeight * 0.001, 3);
    }

    if (rawWeight === 0xffff) {
        return { unit: imperial ? "lb" : "kg", raw: null, kg: null, timestamp, userId, bmi, heightM, unsuccessful: true };
    }

    const raw = imperial ? round(rawWeight * 0.01, 2) : round(rawWeight * 0.005, 3);
    const kg = round(imperial ? raw * LB_TO_KG : raw, 2);

    return { unit: imperial ? "lb" : "kg", raw, kg, timestamp, userId, bmi, heightM, unsuccessful: false };
};

// ---------- Glucose Measurement (0x2A18, Glucose service 0x1808) ----------
// Flags: bit0 time offset; bit1 concentration + type/sample location;
// bit2 concentration units (0 kg/L, 1 mol/L); bit3 sensor status
// annunciation; bit4 context information follows (0x2A34).
// Fields: sequence number uint16, base time 7, [time offset sint16 min],
// [concentration SFLOAT, type (low nibble) + sample location (high nibble)],
// [sensor status annunciation uint16].
const GLUCOSE_TYPES = {
    1: "CAPILLARY_WHOLE_BLOOD",
    2: "CAPILLARY_PLASMA",
    3: "VENOUS_WHOLE_BLOOD",
    4: "VENOUS_PLASMA",
    5: "ARTERIAL_WHOLE_BLOOD",
    6: "ARTERIAL_PLASMA",
    7: "UNDETERMINED_WHOLE_BLOOD",
    8: "UNDETERMINED_PLASMA",
    9: "INTERSTITIAL_FLUID",
    10: "CONTROL_SOLUTION",
};

const GLUCOSE_LOCATIONS = { 1: "FINGER", 2: "ALTERNATE_SITE", 3: "EARLOBE", 4: "CONTROL_SOLUTION", 15: "NOT_AVAILABLE" };

const GLUCOSE_STATUS = {
    batteryLow: 0,
    sensorMalfunction: 1,
    sampleSizeInsufficient: 2,
    stripInsertionError: 3,
    stripTypeIncorrect: 4,
    resultTooHigh: 5,
    resultTooLow: 6,
    temperatureTooHigh: 7,
    temperatureTooLow: 8,
    readInterrupted: 9,
    generalFault: 10,
    timeFault: 11,
};

// mg/dL per unit: kg/L x 100000; mol/L x 18016 (glucose 180.16 g/mol).
export const KG_PER_L_TO_MG_DL = 100000;
export const MOL_PER_L_TO_MG_DL = 18016;

export const parseGlucoseMeasurement = (value) => {
    const view = toDataView(value);
    need(view, 0, 10, "Glucose");
    const flags = view.getUint8(0);
    const sequenceNumber = view.getUint16(1, true);
    const baseTime = readDateTime(view, 3);
    let offset = 10;

    let timeOffsetMinutes = 0;
    if (bit(flags, 0)) {
        need(view, offset, 2, "Glucose time offset");
        timeOffsetMinutes = view.getInt16(offset, true);
        offset += 2;
    }

    const unit = bit(flags, 2) ? "mol/L" : "kg/L";
    let raw = null;
    let mgDl = null;
    let sampleType = null;
    let sampleLocation = null;

    if (bit(flags, 1)) {
        need(view, offset, 3, "Glucose concentration");
        raw = readSfloat(view, offset);
        const typeLocation = view.getUint8(offset + 2);
        sampleType = GLUCOSE_TYPES[typeLocation & 0x0f] || null;
        sampleLocation = GLUCOSE_LOCATIONS[typeLocation >> 4] || null;
        offset += 3;

        if (raw !== null) {
            mgDl = Math.round(raw * (unit === "mol/L" ? MOL_PER_L_TO_MG_DL : KG_PER_L_TO_MG_DL));
        }
    }

    let status = null;
    if (bit(flags, 3)) {
        need(view, offset, 2, "Glucose status");
        const rawStatus = view.getUint16(offset, true);
        status = Object.fromEntries(Object.entries(GLUCOSE_STATUS).map(([name, n]) => [name, bit(rawStatus, n)]));
    }

    const timestamp = baseTime ? new Date(baseTime.getTime() + timeOffsetMinutes * 60000) : null;

    // Control-solution checks and readings the meter itself marks as faulty
    // or out of its range are not patient measurements.
    const usable =
        mgDl !== null &&
        sampleType !== "CONTROL_SOLUTION" &&
        sampleLocation !== "CONTROL_SOLUTION" &&
        !(
            status &&
            (status.sensorMalfunction ||
                status.sampleSizeInsufficient ||
                status.stripInsertionError ||
                status.stripTypeIncorrect ||
                status.resultTooHigh ||
                status.resultTooLow ||
                status.readInterrupted ||
                status.generalFault)
        );

    return {
        sequenceNumber,
        timestamp,
        unit,
        raw,
        mgDl,
        sampleType,
        sampleLocation,
        status,
        hasContext: bit(flags, 4),
        usable,
    };
};

// ---------- Record Access Control Point (0x2A52) ----------
// Op codes: 0x01 report stored records, 0x04 report number of records,
// 0x05 number of records response, 0x06 response code. Operator 0x01 =
// all records. Response code values: 0x01 success, 0x06 no records found.
export const RACP = {
    REPORT_STORED_RECORDS: 0x01,
    REPORT_NUMBER_OF_RECORDS: 0x04,
    NUMBER_OF_RECORDS_RESPONSE: 0x05,
    RESPONSE_CODE: 0x06,
    OPERATOR_ALL: 0x01,
};

const RACP_RESULTS = {
    0x01: "SUCCESS",
    0x02: "OP_CODE_NOT_SUPPORTED",
    0x03: "INVALID_OPERATOR",
    0x04: "OPERATOR_NOT_SUPPORTED",
    0x05: "INVALID_OPERAND",
    0x06: "NO_RECORDS_FOUND",
    0x07: "ABORT_UNSUCCESSFUL",
    0x08: "PROCEDURE_NOT_COMPLETED",
    0x09: "OPERAND_NOT_SUPPORTED",
};

export const racpReportAllRecords = () => Uint8Array.of(RACP.REPORT_STORED_RECORDS, RACP.OPERATOR_ALL);

export const parseRacpResponse = (value) => {
    const view = toDataView(value);
    need(view, 0, 2, "RACP");
    const opCode = view.getUint8(0);

    if (opCode === RACP.RESPONSE_CODE) {
        need(view, 0, 4, "RACP response");
        const code = view.getUint8(3);
        return { opCode, requestOpCode: view.getUint8(2), result: RACP_RESULTS[code] || "UNKNOWN", code };
    }

    if (opCode === RACP.NUMBER_OF_RECORDS_RESPONSE) {
        need(view, 0, 4, "RACP count");
        return { opCode, count: view.getUint16(2, true) };
    }

    return { opCode };
};

// ---------- Battery Level (0x2A19) ----------
export const parseBatteryLevel = (value) => {
    const view = toDataView(value);
    need(view, 0, 1, "Battery");
    const level = view.getUint8(0);
    return level <= 100 ? level : null;
};
