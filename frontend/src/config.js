// Set VITE_API_URL in frontend/.env for non-local environments.
export const API_URL =
    import.meta.env.VITE_API_URL || "http://localhost:5000";
