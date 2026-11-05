import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api, queryString } from "../../lib/api";
import i18n from "../../i18n";

// Query keys for the patient area, so mutations can invalidate precisely.
export const keys = {
    profile: ["patient", "profile"],
    appointments: ["patient", "appointments"],
    reports: ["patient", "reports"],
    prescriptions: ["patient", "prescriptions"],
    consents: ["patient", "consents"],
    accessLog: ["patient", "access-log"],
    emergencies: ["patient", "emergencies"],
};

export const isProfileMissing = (error) =>
    error?.status === 404 && /patient profile not found/i.test(error.message || "");

// Most patient endpoints answer 404 "Patient profile not found" until the
// profile exists. Treat that as "no data yet" rather than an error.
const orEmpty = (path, fallback) => async () => {
    try {
        return await api(path);
    } catch (error) {
        if (isProfileMissing(error)) return fallback;
        throw error;
    }
};

// `data` is the profile, or null when the patient hasn't created one yet.
export const useProfile = () =>
    useQuery({ queryKey: keys.profile, queryFn: orEmpty("/patients/profile", null) });

export const useAppointments = () =>
    useQuery({ queryKey: keys.appointments, queryFn: orEmpty("/appointments/my", []) });

export const usePrescriptions = () =>
    useQuery({ queryKey: keys.prescriptions, queryFn: orEmpty("/prescriptions/my", []) });

export const useReports = () =>
    useQuery({ queryKey: keys.reports, queryFn: orEmpty("/reports/my", []) });

export const ACTIVE_EMERGENCY_STATUSES = [
    "REQUESTED",
    "HOSPITAL_ACCEPTED",
    "AMBULANCE_ASSIGNED",
    "AMBULANCE_DISPATCHED",
    "ARRIVING",
    "PATIENT_PICKED_UP",
    "HOSPITAL_ARRIVED",
];

export const findActiveEmergency = (emergencies) =>
    (emergencies || []).find((item) => ACTIVE_EMERGENCY_STATUSES.includes(item.status)) || null;

export const useEmergencies = (options = {}) =>
    useQuery({
        queryKey: keys.emergencies,
        queryFn: orEmpty("/emergencies/my", []),
        ...options,
    });

// Doctor names arrive nested differently per endpoint.
// Callers must use useTranslation() so the fallback re-renders on a language change.
export const doctorName = (doctor) =>
    doctor?.userId?.name || doctor?.name || i18n.t("doctorFallback", { ns: "patient" });

const OPEN_APPOINTMENT_STATUSES = ["PENDING", "CONFIRMED"];

// A video appointment stays "upcoming" until its call window closes (the
// slot end plus 60 minutes), so the Join button stays reachable.
const upcomingUntil = (appointment) => {
    const start = new Date(appointment.appointmentDate).getTime();
    return appointment.mode === "VIDEO"
        ? start + ((appointment.durationMinutes || 15) + 60) * 60000
        : start;
};

export const isUpcomingAppointment = (appointment) =>
    OPEN_APPOINTMENT_STATUSES.includes(appointment.status) &&
    upcomingUntil(appointment) >= Date.now();

export const isCancelledAppointment = (appointment) =>
    ["CANCELLED", "REJECTED"].includes(appointment.status);

export const useDebouncedValue = (value, delay = 350) => {
    const [debounced, setDebounced] = useState(value);

    useEffect(() => {
        const timer = setTimeout(() => setDebounced(value), delay);
        return () => clearTimeout(timer);
    }, [value, delay]);

    return debounced;
};

// Field errors from an ApiError, or {} for anything else.
export const fieldErrors = (error) => error?.errors || {};

// Server search values; display names are `patient:doctors.specializations.<value>`.
export const COMMON_SPECIALIZATIONS = [
    "General Medicine",
    "Cardiology",
    "Dermatology",
    "Endocrinology",
    "ENT",
    "Gastroenterology",
    "Gynaecology",
    "Neurology",
    "Ophthalmology",
    "Orthopaedics",
    "Paediatrics",
    "Psychiatry",
    "Pulmonology",
    "Urology",
];

// Debounced public doctor directory search.
export const useDoctorSearch = ({ q = "", specialization = "", city = "", page = 1, limit = 12 }) => {
    // Debounce a string so a fresh object each render doesn't retrigger.
    const filters = useDebouncedValue(
        JSON.stringify({ q: q.trim(), specialization: specialization.trim(), city: city.trim() })
    );

    return useQuery({
        queryKey: ["doctors", filters, page, limit],
        queryFn: () => api(`/doctors${queryString({ ...JSON.parse(filters), page, limit })}`),
        placeholderData: keepPreviousData,
    });
};
