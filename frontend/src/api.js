import { getToken } from "./auth";
import { API_URL } from "./config";

export const loginPatient = async (email, password) => {
    const response = await fetch(`${API_URL}/api/auth/login`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            email,
            password,
        }),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.message || "Login failed");
    }

    return result.data;
};

export const getMyEmergencies = async () => {
    const token = getToken();

    const response = await fetch(
        `${API_URL}/api/emergencies/my`,
        {
            method: "GET",
            headers: {
                Authorization: `Bearer ${token}`,
            },
        }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message || "Failed to fetch emergencies"
        );
    }

    return result.data;
};