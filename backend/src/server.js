require("dotenv").config();

const app = require("./app");
const connectDatabase = require("./config/database");

const PORT = process.env.PORT || 5000;

const startServer = async () => {
    await connectDatabase();

    const server = app.listen(PORT, () => {
        console.log(`🚀 Arogya Mitra API running on port ${PORT}`);
        console.log(`📍 http://localhost:${PORT}`);
        console.log(`❤️  Health: http://localhost:${PORT}/api/health`);
    });

    const shutdown = (signal) => {
        console.log(`\n${signal} received. Shutting down gracefully...`);

        server.close(() => {
            console.log("Server closed.");
            process.exit(0);
        });
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
};

startServer();