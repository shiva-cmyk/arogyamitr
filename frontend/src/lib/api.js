import { API_URL } from "../config";
import { getFreshToken, refreshSession } from "../auth";
import { actingForHeader } from "./actingFor";
import i18n from "../i18n";

// The API answers in English. The most common messages (sign-in, field
// validation, rate limits) are shown in the user's language; everything
// else is shown as returned. The original stays on `serverMessage`.
const SERVER_MESSAGES = {
    "Password is required": "passwordRequired",
    "Password must be at least 8 characters": "passwordMin",
    "Password must be at most 72 characters": "passwordMax",
    "Password must contain at least one letter and one number": "passwordLetterNumber",
    "Email is required": "emailRequired",
    "Enter a valid email address": "emailInvalid",
    "Name must be at least 2 characters": "nameMin",
    "Invalid email or password": "invalidCredentials",
    "User with this email already exists": "emailTaken",
    "Too many requests. Please try again later.": "tooManyRequests",
    "Too many login attempts. Please try again in 15 minutes.": "tooManyRequests",
    "Authentication required": "sessionExpired",
    "Validation failed": "validationFailed",
    "Access denied": "forbidden",
    "Something went wrong on our side. Please try again.": "serverError",
};

export const localizeServerMessage = (message) => {
    const key = SERVER_MESSAGES[message];
    return key ? i18n.t(`serverErrors.${key}`, { ns: "common" }) : message;
};

const localizeFieldErrors = (errors) =>
    Object.fromEntries(
        Object.entries(errors || {}).map(([field, value]) => [
            field,
            typeof value === "string" ? localizeServerMessage(value) : value,
        ])
    );

// Error carrying the API's status, message and field errors.
export class ApiError extends Error {
    constructor(status, message, errors) {
        super(localizeServerMessage(message));
        this.serverMessage = message;
        this.status = status;
        this.errors = localizeFieldErrors(errors);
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
// An expired access token is refreshed (via the httpOnly cookie) and the
// request retried once before the session is treated as ended.
export const api = async (path, options = {}, retried = false) => {
    const { method = "GET", body, formData, signal } = options;
    const headers = {};
    const token = await getFreshToken();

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
            // Lets /auth endpoints set and read the refresh cookie.
            credentials: "include",
        });
    } catch (error) {
        if (error.name === "AbortError") {
            throw error;
        }

        throw new ApiError(0, i18n.t("errors.network", { ns: "common" }));
    }

    let payload = {};

    try {
        payload = await response.json();
    } catch {
        // Non-JSON error page; fall through with an empty payload.
    }

    if (!response.ok || payload.success === false) {
        if (response.status === 401 && token && !path.startsWith("/auth/")) {
            if (!retried && (await refreshSession().catch(() => null))) {
                return api(path, options, true);
            }

            listeners.forEach((listener) => listener());
        }

        throw new ApiError(
            response.status,
            payload.message || i18n.t("errors.requestFailed", { ns: "common", status: response.status }),
            payload.errors
        );
    }

    return payload.data;
};

// Fetches an authenticated file (e.g. a report) and opens it in a new tab.
export const openProtectedFile = async (path) => {
    const actingFor = actingForHeader();
    const request = async () =>
        fetch(`${API_URL}${path}`, {
            headers: {
                Authorization: `Bearer ${await getFreshToken()}`,
                ...(actingFor && { "X-Acting-For": actingFor }),
            },
        });

    let response = await request();

    // Expired access token: refresh once via the cookie and retry.
    if (response.status === 401 && (await refreshSession().catch(() => null))) {
        response = await request();
    }

    if (!response.ok) {
        throw new ApiError(response.status, i18n.t("errors.fileOpen", { ns: "common" }));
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
