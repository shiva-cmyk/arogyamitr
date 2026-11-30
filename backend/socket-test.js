// Manual Socket.IO check.
// Usage: TOKEN=<jwt> EMERGENCY_ID=<id> node socket-test.js
const { io } = require("socket.io-client");

const socket = io(process.env.API_URL || "http://localhost:5000", {
    auth: { token: process.env.TOKEN },
});

socket.on("connect", () => {
    console.log("✅ Connected to Socket.IO");
    console.log("🔌 Socket ID:", socket.id);

    socket.emit("join_emergency", process.env.EMERGENCY_ID, (response) => {
        console.log("🚑 join_emergency:", response);
    });
});

socket.on("ambulance:location", (data) => {
    console.log("📍 Ambulance location received:");
    console.log(data);
});

socket.on("emergency:status", (data) => {
    console.log("🚨 Emergency status:", data);
});

socket.on("emergency:incoming", (data) => {
    console.log("🆘 Incoming emergency:", data);
});

socket.on("connect_error", (error) => {
    console.error("❌ Socket connection error:", error.message);
});

socket.on("disconnect", () => {
    console.log("🔌 Socket disconnected");
});
