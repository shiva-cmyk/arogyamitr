import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { setActingFor } from "../../lib/actingFor";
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

export const CAREGIVER_SCOPES = [
    { value: "VIEW_VITALS", label: "Vitals", help: "Blood pressure, sugar, heart rate and other readings" },
    { value: "VIEW_ALERTS", label: "Health alerts", help: "Be told when a reading is outside the safe range" },
    { value: "VIEW_MEDICATIONS", label: "Medicines", help: "Today's doses, and a heads-up if 2 or more are missed" },
    { value: "VIEW_APPOINTMENTS", label: "Appointments", help: "Upcoming and past doctor visits" },
    { value: "RECEIVE_SOS", label: "SOS alerts", help: "An urgent alert when an SOS is raised, accepted or completed" },
];

export const SCOPE_LABEL = Object.fromEntries(CAREGIVER_SCOPES.map((s) => [s.value, s.label]));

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

export const DOSE_LABEL = {
    TAKEN: "Taken",
    SKIPPED: "Skipped",
    MISSED: "Missed",
    DUE: "Due now",
    UPCOMING: "Upcoming",
};
