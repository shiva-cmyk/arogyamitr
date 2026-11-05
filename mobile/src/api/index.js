import { API_URL } from "../config";
import { createApiClient } from "./client";
import { tokenStore } from "./tokenStore";

export { ApiError, isTransientError } from "./client";

const expiredListeners = new Set();

// Lets the auth layer show "please sign in again" from anywhere.
export const onSessionExpired = (listener) => {
    expiredListeners.add(listener);
    return () => expiredListeners.delete(listener);
};

export const apiClient = createApiClient({
    baseUrl: API_URL,
    tokenStore,
    onSessionExpired: () => expiredListeners.forEach((listener) => listener()),
});

export const api = apiClient.request;

// Most patient endpoints answer 404 "Patient profile not found" until the
// profile exists. Treat that as "no data yet" (same rule as the web app).
export const isProfileMissing = (error) =>
    error?.status === 404 && /patient profile not found/i.test(error.message || "");

export const orEmpty = async (promise, fallback) => {
    try {
        return await promise;
    } catch (error) {
        if (isProfileMissing(error)) return fallback;
        throw error;
    }
};

export const endpoints = {
    me: () => api("/auth/me"),
    // Returns { user }.
    updatePreferences: (preferences) => api("/auth/preferences", { method: "PUT", body: preferences }),
    profile: () => orEmpty(api("/patients/profile"), null),
    createEmptyProfile: () => api("/patients/profile", { method: "POST", body: {} }),
    appointments: () => orEmpty(api("/appointments/my"), []),
    prescriptions: () => orEmpty(api("/prescriptions/my"), []),
    notifications: (page = 1) => api(`/notifications?page=${page}&limit=30`),
    markNotificationRead: (id) => api(`/notifications/${id}/read`, { method: "PUT" }),
    markAllNotificationsRead: () => api("/notifications/read-all", { method: "PUT" }),
    vitalsSummary: (days = 7) => orEmpty(api(`/vitals/summary?days=${days}`), []),
    vitalAlerts: () => orEmpty(api("/vitals/alerts"), []),
    uploadVitals: (readings) => api("/vitals/batch", { method: "POST", body: { readings } }),
    myEmergencies: () => orEmpty(api("/emergencies/my"), []),
    createEmergency: (body) => api("/emergencies", { method: "POST", body }),
    cancelEmergency: (id, reason) =>
        api(`/emergencies/${id}/cancel`, { method: "PUT", body: { reason } }),
    registerDevice: (platform, expoPushToken) =>
        api("/devices", { method: "POST", body: { platform, expoPushToken } }),
    removeDevice: (expoPushToken) =>
        api(`/devices/${encodeURIComponent(expoPushToken)}`, { method: "DELETE" }),
};
