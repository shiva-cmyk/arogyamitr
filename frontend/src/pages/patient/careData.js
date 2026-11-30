import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { setActingFor } from "../../lib/actingFor";
import { vitalLabel } from "../../lib/vitals";
import { isProfileMissing } from "./patientData";

// Query keys for medicines and family care. Patient-record keys live under
// "patient" so switching who you act for can reset them all at once.
export const careKeys = {
    medications: ["patient", "medications"],
    adherence: (days) => ["patient", "adherence", days],
    caregivers: ["family", "caregivers"],
    invitations: ["family", "invitations"],
    people: ["family", "people"],
    person: (id) => ["family", "people", id],
    section: (id, section, query) => ["family", "people", id, section, query],
    dependants: ["family", "dependants"],
};

const orNull = (path) => async () => {
    try {
        return await api(path);
    } catch (error) {
        if (isProfileMissing(error)) return null;
        throw error;
    }
};

// { date, timeZone, schedules, today, summary, nextDose } or null without a profile.
export const useMedications = (options = {}) =>
    useQuery({ queryKey: careKeys.medications, queryFn: orNull("/medications"), ...options });

export const useAdherence = (days = 30) =>
    useQuery({ queryKey: careKeys.adherence(days), queryFn: orNull(`/medications/adherence?days=${days}`) });

export const useMedicationMutation = (mutationFn, options = {}) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn,
        ...options,
        onSuccess: (...args) => {
            queryClient.invalidateQueries({ queryKey: careKeys.medications });
            queryClient.invalidateQueries({ queryKey: ["patient", "adherence"] });
            options.onSuccess?.(...args);
        },
    });
};

export const useCaregivers = () => useQuery({ queryKey: careKeys.caregivers, queryFn: orNull("/caregivers") });

export const useInvitations = () =>
    useQuery({ queryKey: careKeys.invitations, queryFn: () => api("/caregivers/invitations") });

export const usePeople = () =>
    useQuery({ queryKey: careKeys.people, queryFn: () => api("/caregivers/people"), refetchInterval: 60000 });

export const usePerson = (patientId) =>
    useQuery({ queryKey: careKeys.person(patientId), queryFn: () => api(`/caregivers/people/${patientId}`) });

export const usePersonSection = (patientId, section, { enabled = true, query = "" } = {}) =>
    useQuery({
        queryKey: careKeys.section(patientId, section, query),
        queryFn: () => api(`/caregivers/people/${patientId}/${section}${query}`),
        enabled,
    });

export const useDependants = () =>
    useQuery({ queryKey: careKeys.dependants, queryFn: () => api("/caregivers/dependants") });

// Switches whose record the patient area shows, and drops every cached
// patient-record query so nothing from the previous person is shown.
export const useSwitchActingFor = () => {
    const queryClient = useQueryClient();

    return (dependant) => {
        setActingFor(dependant);
        queryClient.resetQueries();
    };
};

// What a caregiver can be allowed to see. Text lives in care.json under
// `scopes.<value>.label` / `.help` and is translated at render time.
export const CAREGIVER_SCOPES = ["VIEW_VITALS", "VIEW_ALERTS", "VIEW_MEDICATIONS", "VIEW_APPOINTMENTS", "RECEIVE_SOS"];

export const DOSE_TONE = {
    TAKEN: "success",
    SKIPPED: "warning",
    MISSED: "danger",
    DUE: "info",
    UPCOMING: undefined,
};

export const vitalText = (vital) =>
    vital.type === "BLOOD_PRESSURE"
        ? `${vital.systolic}/${vital.diastolic} ${vital.unit}`
        : `${vital.value} ${vital.unit}`;

// Dose states (care.json `dose.*`), translated at render time with
// t(DOSE_LABEL_KEY[status]).
export const DOSE_LABEL_KEY = {
    TAKEN: "care:dose.TAKEN",
    SKIPPED: "care:dose.SKIPPED",
    MISSED: "care:dose.MISSED",
    DUE: "care:dose.DUE",
    UPCOMING: "care:dose.UPCOMING",
};

// Chart title such as "Heart rate (daily average)" or "Steps (daily total)".
// `t` comes from the caller's useTranslation() so the chart re-renders on a
// language change.
export const dailyChartTitle = (t, type) =>
    t(["STEPS", "SLEEP"].includes(type) ? "care:health.chartTitleTotal" : "care:health.chartTitleAverage", {
        vital: vitalLabel(type),
    });

// Display name for a stored relationship value (unknown values as typed).
export const relationshipLabel = (t, relationship) =>
    relationship ? t(`care:relationship.${relationship}`, { defaultValue: relationship }) : "";

// Relationship values are stored in English on the server; their display
// names live in care.json under `relationship.*`.
export const RELATIONSHIPS = ["Mother", "Father", "Son", "Daughter", "Spouse", "Sibling", "Grandparent", "Friend", "Other"];
