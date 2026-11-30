// Browser origins allowed to call the API with credentials.
// CLIENT_URL may list several origins, comma-separated.
const allowedOrigins = () =>
    (process.env.CLIENT_URL || "http://localhost:5173")
        .split(",")
        .map((origin) => origin.trim().replace(/\/$/, ""))
        .filter(Boolean);

module.exports = {
    allowedOrigins,
};
