// The backend's vital types and canonical units
// (backend/src/modules/vitals/vital.model.js VITAL_TYPES). Readings are
// converted to these units on the phone; the server rejects anything else.
export const VITAL_TYPES = {
    HEART_RATE: { unit: "bpm", min: 20, max: 250, label: "Heart rate", decimals: 0 },
    RESTING_HEART_RATE: { unit: "bpm", min: 20, max: 200, label: "Resting heart rate", decimals: 0 },
    SPO2: { unit: "%", min: 50, max: 100, label: "SpO2 (oxygen)", decimals: 1 },
    BLOOD_PRESSURE: { unit: "mmHg", label: "Blood pressure", decimals: 0 },
    TEMPERATURE: { unit: "°C", min: 30, max: 45, label: "Temperature", decimals: 1 },
    RESPIRATORY_RATE: { unit: "breaths/min", min: 4, max: 70, label: "Breathing rate", decimals: 0 },
    HRV: { unit: "ms", min: 1, max: 300, label: "Heart rate variability", decimals: 1 },
    STEPS: { unit: "steps", min: 0, max: 100000, label: "Steps", decimals: 0 },
    SLEEP: { unit: "min", min: 0, max: 1440, label: "Sleep", decimals: 0 },
    WEIGHT: { unit: "kg", min: 1, max: 400, label: "Weight", decimals: 1 },
    BLOOD_GLUCOSE: { unit: "mg/dL", min: 20, max: 700, label: "Blood glucose", decimals: 0 },
};

export const ALL_VITAL_TYPES = Object.keys(VITAL_TYPES);

// Per-reading types synced in time windows; STEPS is synced as daily totals.
export const WINDOWED_TYPES = ALL_VITAL_TYPES.filter((type) => type !== "STEPS");

// 1 mmol/L of glucose = 18.0 mg/dL (molar mass ~180 g/mol).
export const MMOL_TO_MG_DL = 18.0;
export const LB_TO_KG = 0.45359237;

export const SOURCE_APPS = {
    HEALTH_CONNECT: "HEALTH_CONNECT",
    HEALTHKIT: "HEALTHKIT",
    MOCK: "DEMO_MOCK",
};
