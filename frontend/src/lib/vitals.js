// Display names for vital types, shared by the patient and doctor areas.
export const VITAL_LABELS = {
    HEART_RATE: "Heart rate",
    RESTING_HEART_RATE: "Resting heart rate",
    SPO2: "Blood oxygen (SpO₂)",
    BLOOD_PRESSURE: "Blood pressure",
    TEMPERATURE: "Temperature",
    RESPIRATORY_RATE: "Breathing rate",
    HRV: "Heart rate variability",
    STEPS: "Steps",
    SLEEP: "Sleep",
    WEIGHT: "Weight",
    BLOOD_GLUCOSE: "Blood glucose",
};

export const vitalLabel = (type) => VITAL_LABELS[type] || type;
