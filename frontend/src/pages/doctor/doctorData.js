// Queries, helpers and constants shared by the doctor area. No components
// here, so fast refresh keeps working for the page files.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, ApiError } from "../../lib/api";
import { ageFrom, humanize } from "../../lib/format";

export const keys = {
    all: ["doctor"],
    profile: ["doctor", "profile"],
    appointments: ["doctor", "appointments"],
    prescriptions: ["doctor", "prescriptions"],
    patients: ["doctor", "patients"],
    patient: (id) => ["doctor", "patient", id],
};

// The profile is 404 until the doctor creates it; that is a normal state
// (resolves to null), not an error.
export const useProfile = () =>
    useQuery({
        queryKey: keys.profile,
        queryFn: async () => {
            try {
                return await api("/doctors/profile");
            } catch (error) {
                if (error instanceof ApiError && error.status === 404) return null;
                throw error;
            }
        },
        staleTime: 60000,
    });

export const useAppointments = (options = {}) =>
    useQuery({
        queryKey: keys.appointments,
        queryFn: () => api("/appointments/doctor"),
        ...options,
    });

export const usePrescriptions = (options = {}) =>
    useQuery({
        queryKey: keys.prescriptions,
        queryFn: () => api("/prescriptions/doctor"),
        ...options,
    });

export const usePatients = (options = {}) =>
    useQuery({
        queryKey: keys.patients,
        queryFn: () => api("/doctors/patients"),
        ...options,
    });

// PUT /appointments/:id/status. A 409 means someone else changed it first,
// so the list is refetched either way.
export const useAppointmentStatus = ({ onSuccess } = {}) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, ...body }) =>
            api(`/appointments/${id}/status`, { method: "PUT", body }),
        onSuccess: (data, variables) => {
            queryClient.invalidateQueries({ queryKey: keys.appointments });
            onSuccess?.(data, variables);
        },
        onError: (error) => {
            if (error.status === 409 || error.status === 400) {
                queryClient.invalidateQueries({ queryKey: keys.appointments });
            }
        },
    });
};

// "Asha Reddy · 47 y · Female · B+" pieces for a populated patient.
export const patientFacts = (patient) => {
    if (!patient) return [];
    const age = ageFrom(patient.dateOfBirth);
    return [
        age !== null ? `${age} y` : null,
        patient.gender ? humanize(patient.gender) : null,
        patient.bloodGroup || null,
    ].filter(Boolean);
};

export const patientName = (patient) => patient?.userId?.name || patient?.name || "Patient";

export const sameLocalDay = (a, b = new Date()) => {
    const x = new Date(a);
    return (
        x.getFullYear() === b.getFullYear() &&
        x.getMonth() === b.getMonth() &&
        x.getDate() === b.getDate()
    );
};

export const byDateAsc = (a, b) => new Date(a.appointmentDate) - new Date(b.appointmentDate);
export const byDateDesc = (a, b) => new Date(b.appointmentDate) - new Date(a.appointmentDate);

// Id of a field that may or may not be populated.
export const idOf = (value) => (value && typeof value === "object" ? value._id : value);

// Message for a failed mutation, with a clearer line for the 409 race.
export const mutationMessage = (error) => {
    if (!error) return null;
    if (error.status === 409) {
        return `${error.message} The list has been refreshed.`;
    }
    return error.message;
};

export const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

export const SCOPE_LABELS = {
    PROFILE: "Profile & allergies",
    REPORTS: "Reports",
    PRESCRIPTIONS: "Prescriptions",
    APPOINTMENTS: "Appointments",
    VITALS: "Vitals",
};

export const daysUntil = (value) =>
    Math.ceil((new Date(value).getTime() - Date.now()) / 86400000);

// "Dr. Vikram Rao · MBBS, MD · Cardiology · Reg. no. TSMC-50000"
export const prescriberLine = (profile, name) =>
    [name, profile?.qualification, profile?.specialization, profile?.licenseNumber && `Reg. no. ${profile.licenseNumber}`]
        .filter(Boolean)
        .join(" · ");
