// HTTP client for the Arogya Mitra API envelope ({ success, message, data,
// errors }), mirroring frontend/src/lib/api.js, plus mobile sessions:
//
// - Every request says `X-Client: mobile`, so login returns a refresh token
//   once the backend supports it.
// - On 401 with a stored refresh token: refresh once (shared by concurrent
//   requests), then retry the request once.
// - With no refresh token (older backend) or a refused refresh: clear the
//   session and call onSessionExpired so the UI asks the patient to sign in.
// - A refresh that fails because the network is down does NOT sign the
//   patient out: they may be offline in an emergency.

// `code` marks errors written by the app rather than the server, so the UI
// can show them in the patient's language ("network", "sessionExpired",
// "requestFailed"). Server messages are shown as returned.
export class ApiError extends Error {
    constructor(status, message, errors, code) {
        super(message);
        this.name = "ApiError";
        this.status = status;
        this.errors = errors || {};
        if (code) this.code = code;
    }
}

export const NETWORK_ERROR_MESSAGE = "Can't reach the server. Check your connection and try again.";

export const isTransientError = (error) =>
    error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500);

const readJson = async (response) => {
    try {
        return (await response.json()) || {};
    } catch {
        return {};
    }
};

// tokenStore: { getAccessToken, getRefreshToken, setTokens({ accessToken, refreshToken }), clear }
export const createApiClient = ({
    baseUrl,
    tokenStore,
    fetchImpl = (...args) => fetch(...args),
    onSessionExpired = () => {},
    timeoutMs = 20000,
}) => {
    let refreshInFlight = null;

    const send = async (url, init) => {
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

        try {
            return await fetchImpl(url, { ...init, signal: init.signal || controller?.signal });
        } catch (error) {
            throw new ApiError(0, NETWORK_ERROR_MESSAGE, undefined, "network");
        } finally {
            if (timer) clearTimeout(timer);
        }
    };

    const expireSession = async () => {
        await tokenStore.clear();
        onSessionExpired();
    };

    // Resolves true (new tokens stored), false (refresh refused: signed out)
    // or throws ApiError(0) when the server can't be reached.
    const refreshSession = () => {
        if (refreshInFlight) return refreshInFlight;

        refreshInFlight = (async () => {
            const refreshToken = await tokenStore.getRefreshToken();
            if (!refreshToken) return false;

            const response = await send(`${baseUrl}/api/auth/refresh`, {
                method: "POST",
                headers: {
                    Accept: "application/json",
                    "Content-Type": "application/json",
                    "X-Client": "mobile",
                },
                body: JSON.stringify({ refreshToken }),
            });
            const payload = await readJson(response);

            if (response.status >= 500) {
                throw new ApiError(response.status, payload.message || "Server error while refreshing session");
            }

            if (!response.ok || payload.success === false || !payload.data?.token) {
                return false;
            }

            await tokenStore.setTokens({
                accessToken: payload.data.token,
                // Rotated refresh token if the server issued one.
                refreshToken: payload.data.refreshToken || refreshToken,
            });

            return true;
        })().finally(() => {
            refreshInFlight = null;
        });

        return refreshInFlight;
    };

    const request = async (path, options = {}) => {
        const { method = "GET", body, auth = true, signal, _retried = false } = options;
        const headers = { Accept: "application/json", "X-Client": "mobile" };
        const token = auth ? await tokenStore.getAccessToken() : null;

        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined) headers["Content-Type"] = "application/json";

        const response = await send(`${baseUrl}/api${path}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal,
        });
        const payload = await readJson(response);

        if (response.status === 401 && token) {
            if (!_retried && (await tokenStore.getRefreshToken())) {
                const refreshed = await refreshSession();
                if (refreshed) return request(path, { ...options, _retried: true });
            }

            await expireSession();
            throw new ApiError(401, "Your session has expired. Please sign in again.", undefined, "sessionExpired");
        }

        if (!response.ok || payload.success === false) {
            throw new ApiError(
                response.status,
                payload.message || `Request failed (${response.status})`,
                payload.errors,
                payload.message ? undefined : "requestFailed"
            );
        }

        return payload.data;
    };

    // Returns the user. Stores the refresh token only if the server sent one.
    const login = async (email, password) => {
        const data = await request("/auth/login", {
            method: "POST",
            body: { email, password },
            auth: false,
        });

        await tokenStore.setTokens({
            accessToken: data.token,
            refreshToken: data.refreshToken || null,
        });

        return data.user;
    };

    const logout = () => tokenStore.clear();

    return { request, login, logout, refreshSession };
};
