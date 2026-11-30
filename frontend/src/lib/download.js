import { API_URL } from "../config";
import { getFreshToken, refreshSession } from "../auth";
import { ApiError } from "./api";

// Fetches an authenticated API path and saves the response as a file.
// `path` is relative to /api, like api().
export const downloadFromApi = async (path, filename) => {
    let response;
    const request = async () =>
        fetch(`${API_URL}/api${path}`, {
            headers: { Authorization: `Bearer ${await getFreshToken()}` },
        });

    try {
        response = await request();

        // Expired access token: refresh once via the cookie and retry.
        if (response.status === 401 && (await refreshSession().catch(() => null))) {
            response = await request();
        }
    } catch {
        throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
    }

    if (!response.ok) {
        let message = `Download failed (${response.status})`;
        try {
            message = (await response.json()).message || message;
        } catch {
            // Not JSON; keep the generic message.
        }
        throw new ApiError(response.status, message);
    }

    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
};

export const fhirFilename = (prefix) => `${prefix}-${new Date().toISOString().slice(0, 10)}.fhir.json`;
