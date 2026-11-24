// Characteristic values as a device sends them (little-endian), built by
// hand from the GATT Specification Supplement layouts. Each comment shows
// how the bytes decode.

// 2026-11-25 09:30:00 as a Date Time field: year 0x07EA, 11, 25, 9, 30, 0.
export const DATE_2026_11_25_0930 = [0xea, 0x07, 11, 25, 9, 30, 0];

export const HR = {
    // flags 0x00: uint8 HR, no contact info. 72 bpm.
    uint8: [0x00, 72],
    // flags 0x01: uint16 HR = 0x012C = 300 bpm (out of uint8 range).
    uint16: [0x01, 0x2c, 0x01],
    // flags 0x16: contact supported (bit2) + detected (bit1) + RR present
    // (bit4). HR 80, RR 0x0400 = 1024/1024 s = 1000 ms, RR 0x0333 = 800 ms.
    contactWithRr: [0x16, 80, 0x00, 0x04, 0x33, 0x03],
    // flags 0x04: contact supported but NOT detected. HR 0.
    noContact: [0x04, 0],
    // flags 0x08: energy expended present: HR 65, 0x0102 = 258 kJ.
    energy: [0x08, 65, 0x02, 0x01],
};

export const BP = {
    // flags 0x06: mmHg, time stamp + pulse rate present.
    // SFLOAT 148 = 0x0094, 92 = 0x005C, MAP 111 = 0x006F, pulse 80 = 0x0050.
    withTimeAndPulse: [0x06, 0x94, 0x00, 0x5c, 0x00, 0x6f, 0x00, ...DATE_2026_11_25_0930, 0x50, 0x00],
    // flags 0x01: kPa. 16.0 = mantissa 160, exp -1 -> 0xF0A0;
    // 10.7 -> 0xF06B; MAP 12.5 -> 0xF07D.
    kpa: [0x01, 0xa0, 0xf0, 0x6b, 0xf0, 0x7d, 0xf0],
    // flags 0x1C: pulse + user id + status. 120/80/93, pulse 72, user 1,
    // status 0x000C = irregular pulse (bit2) + pulse above range (bits3-4 = 01).
    withStatus: [0x1c, 0x78, 0x00, 0x50, 0x00, 0x5d, 0x00, 0x48, 0x00, 0x01, 0x0c, 0x00],
    // Truncated: diastolic missing.
    truncated: [0x00, 0x78, 0x00, 0x50],
};

export const PLX = {
    // Spot-check, flags 0x00: SpO2 87 (0x0057), PR 80 (0x0050).
    spotCheck87: [0x00, 0x57, 0x00, 0x50, 0x00],
    // Spot-check, flags 0x03: time stamp + measurement status (0x0080 =
    // validated). SpO2 97, PR 64.
    spotCheckTimed: [0x03, 0x61, 0x00, 0x40, 0x00, ...DATE_2026_11_25_0930, 0x80, 0x00],
    // Spot-check, flags 0x02: status 0x4000 = questionable measurement.
    questionable: [0x02, 0x5a, 0x00, 0x48, 0x00, 0x00, 0x40],
    // Spot-check with time stamp but flag bit4 "device clock not set".
    clockNotSet: [0x11, 0x61, 0x00, 0x40, 0x00, ...DATE_2026_11_25_0930],
    // Continuous, flags 0x01: normal 96/72 + fast 95/74.
    continuousFast: [0x01, 0x60, 0x00, 0x48, 0x00, 0x5f, 0x00, 0x4a, 0x00],
    // Continuous, flags 0x04: status 0x0020 = measurement ongoing.
    continuousOngoing: [0x04, 0x60, 0x00, 0x48, 0x00, 0x20, 0x00],
    // Continuous SpO2 NaN (0x07FF), PR 70.
    continuousNaN: [0x00, 0xff, 0x07, 0x46, 0x00],
};

export const TEMP = {
    // flags 0x00 (°C). FLOAT 36.6 = mantissa 366 (0x00016E), exp -1 (0xFF).
    celsius: [0x00, 0x6e, 0x01, 0x00, 0xff],
    // flags 0x07: °F + time stamp + type. 101.3 °F = 1013 (0x0003F5), exp -1;
    // type 3 = ear.
    fahrenheitTimedEar: [0x07, 0xf5, 0x03, 0x00, 0xff, ...DATE_2026_11_25_0930, 0x03],
    // FLOAT NaN: mantissa 0x7FFFFF.
    nan: [0x00, 0xff, 0xff, 0x7f, 0x00],
    // Negative: -1.5 °C = mantissa -15 (0xFFFFF1), exp -1.
    negative: [0x00, 0xf1, 0xff, 0xff, 0xff],
};

export const WEIGHT = {
    // flags 0x00 (SI): 14100 * 0.005 kg = 70.5 kg (0x3714).
    kg: [0x00, 0x14, 0x37],
    // flags 0x03 (imperial + time stamp): 15432 * 0.01 lb = 154.32 lb.
    lbTimed: [0x03, 0x48, 0x3c, ...DATE_2026_11_25_0930],
    // flags 0x0C: user id 2, BMI 22.4 (224 = 0x00E0), height 1.75 m (1750 = 0x06D6).
    withBmi: [0x0c, 0x14, 0x37, 0x02, 0xe0, 0x00, 0xd6, 0x06],
    // 0xFFFF = measurement unsuccessful.
    unsuccessful: [0x00, 0xff, 0xff],
};

export const GLUCOSE = {
    // flags 0x03: time offset + concentration (kg/L). Sequence 5, base
    // time, offset +5 min, 0.00110 kg/L (mantissa 110 = 0x06E, exp -5 =
    // 0xB -> 0xB06E) = 110 mg/dL, type 1 capillary whole blood + location
    // 1 finger (0x11).
    kgPerL: [0x03, 0x05, 0x00, ...DATE_2026_11_25_0930, 0x05, 0x00, 0x6e, 0xb0, 0x11],
    // flags 0x06: concentration in mol/L, no offset. Sequence 6.
    // 0.0061 mol/L (mantissa 61 = 0x03D, exp -4 = 0xC -> 0xC03D)
    // x 18016 = 109.9 -> 110 mg/dL. Type 2 capillary plasma, finger (0x12).
    molPerL: [0x06, 0x06, 0x00, ...DATE_2026_11_25_0930, 0x3d, 0xc0, 0x12],
    // Control solution (type 10 = 0x0A, location 4 = control: 0x4A).
    controlSolution: [0x02, 0x07, 0x00, ...DATE_2026_11_25_0930, 0x6e, 0xb0, 0x4a],
    // flags 0x0A: concentration + sensor status 0x0020 = result too high.
    tooHigh: [0x0a, 0x08, 0x00, ...DATE_2026_11_25_0930, 0x58, 0xc2, 0x11, 0x20, 0x00],
    // Base time unknown (year 0).
    noTime: [0x02, 0x09, 0x00, 0x00, 0x00, 0, 0, 0, 0, 0, 0x6e, 0xb0, 0x11],
};

export const RACP_FIXTURES = {
    // Response code: op 0x06, operator 0x00, request op 0x01, success 0x01.
    success: [0x06, 0x00, 0x01, 0x01],
    noRecords: [0x06, 0x00, 0x01, 0x06],
    // Number of stored records: op 0x05, operator 0x00, count 12.
    count: [0x05, 0x00, 0x0c, 0x00],
};
