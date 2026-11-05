import i18n from "../i18n";
import { humanize } from "./format";

// Vital types shared by the patient and doctor areas; display names live in
// common.json under `vital.*`.
export const VITAL_TYPES = [
    "HEART_RATE",
    "RESTING_HEART_RATE",
    "SPO2",
    "BLOOD_PRESSURE",
    "TEMPERATURE",
    "RESPIRATORY_RATE",
    "HRV",
    "STEPS",
    "SLEEP",
    "WEIGHT",
    "BLOOD_GLUCOSE",
];

// A vital alert in the reader's language. The server stores an English
// `message` (for the doctor worklist and FHIR export) plus the vital `type`
// and `reading`, which are used here when present.
export const vitalAlertText = (alert) =>
    alert?.type && alert?.reading
        ? i18n.t("vitalAlert", { ns: "common", vital: vitalLabel(alert.type), reading: alert.reading })
        : alert?.message || "";

export const vitalLabel = (type) =>
    type ? i18n.t(`vital.${type}`, { ns: "common", defaultValue: humanize(type) }) : "";
