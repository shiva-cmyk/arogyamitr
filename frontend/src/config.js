// Set VITE_API_URL in frontend/.env for non-local environments. Without it,
// the API is assumed on port 5000 of the host serving the page, so a page
// opened as 127.0.0.1 talks to the API as 127.0.0.1 (and keeps its own
// sign-in cookie, separate from localhost - handy for multi-role demos).
export const API_URL =
    import.meta.env.VITE_API_URL ||
    `${window.location.protocol}//${window.location.hostname}:5000`;
