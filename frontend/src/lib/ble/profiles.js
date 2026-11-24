// The Bluetooth SIG health profiles we support: which service to ask the
// browser for, which characteristics to subscribe to, and how to parse
// them. 16-bit numbers are the SIG-assigned UUIDs; Web Bluetooth accepts
// them directly.
import {
    parseBloodPressureMeasurement,
    parseGlucoseMeasurement,
    parseHeartRateMeasurement,
    parsePlxContinuous,
    parsePlxSpotCheck,
    parseTemperatureMeasurement,
    parseWeightMeasurement,
} from "./parsers.js";

export const BATTERY_SERVICE = 0x180f;
export const BATTERY_LEVEL = 0x2a19;
export const RACP_CHARACTERISTIC = 0x2a52;

export const CHARACTERISTICS = {
    HEART_RATE_MEASUREMENT: 0x2a37,
    BLOOD_PRESSURE_MEASUREMENT: 0x2a35,
    PLX_SPOT_CHECK: 0x2a5e,
    PLX_CONTINUOUS: 0x2a5f,
    TEMPERATURE_MEASUREMENT: 0x2a1c,
    WEIGHT_MEASUREMENT: 0x2a9d,
    GLUCOSE_MEASUREMENT: 0x2a18,
};

// kind: the vitals source kind for readings from this device type.
// stream: readings arrive continuously and are thinned to one a minute.
// racp: stored records are requested through the Record Access Control
//       Point after subscribing (glucose meters send nothing otherwise).
export const DEVICE_PROFILES = {
    HEART_RATE: {
        service: 0x180d,
        kind: "WEARABLE",
        characteristics: [
            { uuid: CHARACTERISTICS.HEART_RATE_MEASUREMENT, parse: parseHeartRateMeasurement, stream: true },
        ],
    },
    BLOOD_PRESSURE: {
        service: 0x1810,
        kind: "CLINICAL_DEVICE",
        characteristics: [{ uuid: CHARACTERISTICS.BLOOD_PRESSURE_MEASUREMENT, parse: parseBloodPressureMeasurement }],
    },
    PULSE_OXIMETER: {
        service: 0x1822,
        kind: "CLINICAL_DEVICE",
        // A device may offer either or both.
        characteristics: [
            { uuid: CHARACTERISTICS.PLX_SPOT_CHECK, parse: parsePlxSpotCheck, optional: true },
            { uuid: CHARACTERISTICS.PLX_CONTINUOUS, parse: parsePlxContinuous, optional: true, stream: true },
        ],
    },
    THERMOMETER: {
        service: 0x1809,
        kind: "CLINICAL_DEVICE",
        characteristics: [{ uuid: CHARACTERISTICS.TEMPERATURE_MEASUREMENT, parse: parseTemperatureMeasurement }],
    },
    SCALE: {
        service: 0x181d,
        kind: "CLINICAL_DEVICE",
        characteristics: [{ uuid: CHARACTERISTICS.WEIGHT_MEASUREMENT, parse: parseWeightMeasurement }],
    },
    GLUCOSE: {
        service: 0x1808,
        kind: "CLINICAL_DEVICE",
        racp: true,
        characteristics: [{ uuid: CHARACTERISTICS.GLUCOSE_MEASUREMENT, parse: parseGlucoseMeasurement }],
    },
};

export const DEVICE_TYPES = Object.keys(DEVICE_PROFILES);

// Options for navigator.bluetooth.requestDevice(). Only devices advertising
// the profile's standard service are offered; battery is optional.
export const requestOptionsFor = (deviceType) => {
    const profile = DEVICE_PROFILES[deviceType];
    if (!profile) throw new Error(`Unknown device type: ${deviceType}`);

    return {
        filters: [{ services: [profile.service] }],
        optionalServices: [BATTERY_SERVICE],
    };
};
