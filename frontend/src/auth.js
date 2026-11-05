import { API_URL } from "./config";

// Session tokens (docs/SECURITY.md):
// - the access token lives only in this module's memory, never in
//   localStorage, so injected scripts or extensions can't lift it from disk;
// - the refresh token is an httpOnly cookie the browser sends only to
//   /api/auth, so page scripts can't read it at all;
// - a reload or a new tab gets a fresh access token from POST /auth/refresh.

let accessToken = null;
let expiresAt = 0;
let inflight = null;

// Refresh a little before expiry so requests never race the clock.
const EARLY_REFRESH_MS = 30 * 1000;

// Tokens from older versions of the app; removed on first load.
try {
    localStorage.removeItem("arogya_mitra_token");
} catch {
    // Storage may be blocked; nothing to clean up then.
}

export const getToken = () => accessToken;

// The id of the current sign-in session (the access token's `sid` claim).
// Unlike the token it survives refreshes and reloads, so per-session state
// (e.g. "acting for a family member") can be tied to it. "" when signed out.
export const getSessionTag = () => {
    if (!accessToken) return "";

    try {
        const payload = accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        return JSON.parse(atob(payload)).sid || "";
    } catch {
        return "";
    }
};

export const saveToken = (token, expiresInSeconds = 900) => {
    accessToken = token;
    expiresAt = Date.now() + expiresInSeconds * 1000;
};

export const removeToken = () => {
    accessToken = null;
    expiresAt = 0;
};

const sessionListeners = new Set();

// Lets the auth context learn about sessions renewed or lost in the
// background (e.g. a refresh that came back 401).
export const onSessionChange = (listener) => {
    sessionListeners.add(listener);
    return () => sessionListeners.delete(listener);
};

// Exchanges the refresh cookie for a new access token. Concurrent callers
// share one request. Resolves to the session data ({ token, user, ... }) or
// null when there is no valid session.
export const refreshSession = () => {
    if (!inflight) {
        inflight = fetch(`${API_URL}/api/auth/refresh`, {
            method: "POST",
            credentials: "include",
        })
            .then(async (response) => {
                if (response.status === 401 || response.status === 403) {
                    removeToken();
                    sessionListeners.forEach((listener) => listener(null));
                    return null;
                }

                const payload = await response.json().catch(() => ({}));

                if (!response.ok || !payload.success) {
                    // Server or network trouble: keep the current state.
                    throw new Error(payload.message || "Could not refresh the session");
                }

                saveToken(payload.data.token, payload.data.expiresIn);
                sessionListeners.forEach((listener) => listener(payload.data));
                return payload.data;
            })
            .finally(() => {
                inflight = null;
            });
    }

    return inflight;
};

// The current access token, refreshed first if it is about to expire.
// Resolves to null when signed out.
export const getFreshToken = async () => {
    if (accessToken && Date.now() < expiresAt - EARLY_REFRESH_MS) {
        return accessToken;
    }

    if (!accessToken) {
        return null;
    }

    const session = await refreshSession().catch(() => null);
    return session?.token || accessToken;
};
