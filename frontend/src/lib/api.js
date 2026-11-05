import { API_URL } from "../config";
import { getToken } from "../auth";
import { actingForHeader } from "./actingFor";

// Error carrying the API's status, message and field errors.
export class ApiError extends Error {
    constructor(status, message, errors) {
        super(message);
        this.status = status;
        this.errors = errors || {};
    }
}

const listeners = new Set();

// Lets the auth layer react to expired sessions anywhere in the app.
export const onUnauthorized = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

// Thin wrapper over fetch for the Arogya Mitra API envelope
// ({ success, message, data, errors }). Returns `data`.
export const api = async (path, { method = "GET", body, formData, signal } = {}) => {
    const headers = {};
    const token = getToken();

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    // A guardian acting for a dependant (only some endpoints honour it).
    const actingFor = actingForHeader();
    if (actingFor) {
        headers["X-Acting-For"] = actingFor;
    }

    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    let response;

    try {
        response = await fetch(`${API_URL}/api${path}`, {
            method,
            headers,
            body: formData || (body !== undefined ? JSON.stringify(body) : undefined),
            signal,
        });
    } catch (error) {
        if (error.name === "AbortError") {
            throw error;
        }

        throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
    }

    let payload = {};

    try {
        payload = await response.json();
    } catch {
        // Non-JSON error page; fall through with an empty payload.
    }

    if (!response.ok || payload.success === false) {
        if (response.status === 401 && token) {
            listeners.forEach((listener) => listener());
        }

        throw new ApiError(
            response.status,
            payload.message || `Request failed (${response.status})`,
            payload.errors
        );
    }

    return payload.data;
};

// Fetches an authenticated file (e.g. a report) and opens it in a new tab.
export const openProtectedFile = async (path) => {
    const actingFor = actingForHeader();
    const response = await fetch(`${API_URL}${path}`, {
        headers: {
            Authorization: `Bearer ${getToken()}`,
            ...(actingFor && { "X-Acting-For": actingFor }),
        },
    });

    if (!response.ok) {
        throw new ApiError(response.status, "Could not open the file");
    }

    const url = URL.createObjectURL(await response.blob());
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
};

export const queryString = (params) => {
    const search = new URLSearchParams();

    Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== "") {
            search.set(key, value);
        }
    });

    const text = search.toString();
    return text ? `?${text}` : "";
};
