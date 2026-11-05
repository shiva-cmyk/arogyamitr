const mongoose = require("mongoose");

const { logger } = require("../utils/logger");

let io;

// Same checks as the HTTP API: signature, expiry and a live session.
const getUserFromToken = (token) => {
    const { authenticateAccessToken } = require("../modules/auth/session.service");
    return authenticateAccessToken(token).catch(() => null);
};

// Only the patient who raised the emergency and the hospital it is routed
// to may receive its live location and status updates.
const canAccessEmergency = async (user, emergencyId) => {
    if (!mongoose.Types.ObjectId.isValid(emergencyId)) {
        return false;
    }

    const Emergency = require("../modules/emergencies/emergency.model");
    const emergency = await Emergency.findById(emergencyId).select(
        "patientId hospitalId"
    );

    if (!emergency) {
        return false;
    }

    if (user.role === "PATIENT") {
        const Patient = require("../modules/patients/patient.model");
        const patient = await Patient.findOne({ userId: user.userId });

        return Boolean(patient && emergency.patientId.equals(patient._id));
    }

    if (user.role === "HOSPITAL") {
        const Hospital = require("../modules/hospitals/hospital.model");
        const hospital = await Hospital.findOne({ userId: user.userId });

        return Boolean(
            hospital &&
            emergency.hospitalId &&
            emergency.hospitalId.equals(hospital._id)
        );
    }

    return false;
};

const initSocket = (server, options = {}) => {
    const { Server } = require("socket.io");

    io = new Server(server, {
        cors: {
            origin: (process.env.CLIENT_URL || "http://localhost:5173")
                .split(",")
                .map((origin) => origin.trim()),
            credentials: true,
        },
        ...options,
    });

    // Every socket must present a valid access token: { auth: { token } }.
    // Clients fetch a fresh one on each (re)connect via the auth callback.
    io.use(async (socket, next) => {
        const user = await getUserFromToken(socket.handshake.auth?.token);

        if (!user) {
            return next(new Error("Authentication required"));
        }

        socket.data.user = user;
        next();
    });

    io.on("connection", async (socket) => {
        const { user } = socket.data;

        logger.debug("socket connected", { socketId: socket.id, role: user.role, userId: user.userId });

        // Personal notifications for every signed-in user.
        socket.join(`user:${user.userId}`);

        // Lets logout / session revocation disconnect this socket at once.
        socket.join(`session:${user.sid}`);

        // Hospitals receive new SOS requests on their own room.
        if (user.role === "HOSPITAL") {
            try {
                const Hospital = require("../modules/hospitals/hospital.model");
                const hospital = await Hospital.findOne({
                    userId: user.userId,
                });

                if (hospital) {
                    socket.join(`hospital:${hospital._id}`);
                }
            } catch (error) {
                console.error("Failed to join hospital room:", error.message);
            }
        }

        socket.on("join_emergency", async (emergencyId, ack) => {
            const reply = typeof ack === "function" ? ack : () => {};

            try {
                if (!(await canAccessEmergency(user, emergencyId))) {
                    return reply({
                        success: false,
                        message: "Not authorised for this emergency",
                    });
                }

                socket.join(`emergency:${emergencyId}`);

                console.log(
                    `🚑 Socket ${socket.id} joined emergency:${emergencyId}`
                );

                reply({ success: true });
            } catch (error) {
                console.error("join_emergency failed:", error.message);
                reply({ success: false, message: "Could not join emergency" });
            }
        });

        socket.on("disconnect", () => {
            console.log(`🔌 Socket disconnected: ${socket.id}`);
        });
    });

    return io;
};

// Disconnects every socket in a room (e.g. a revoked session). Best-effort.
const disconnectRoom = (room) => {
    if (!io) {
        return;
    }

    try {
        io.in(room).disconnectSockets(true);
    } catch (error) {
        logger.error("socket disconnect failed", { room, err: error });
    }
};

const activeSocketCount = () => (io ? io.engine.clientsCount : 0);

const closeSocketServer = () =>
    new Promise((resolve) => {
        if (!io) {
            resolve();
            return;
        }

        const server = io;
        io = undefined;
        server.close(() => resolve());
    });

const getIO = () => {
    if (!io) {
        throw new Error("Socket.IO has not been initialized");
    }

    return io;
};

// Realtime delivery is best-effort: the database is the source of truth,
// so a missing or failing socket server must never fail the request.
const emitToRoom = (room, event, payload) => {
    if (!io) {
        return;
    }

    try {
        io.to(room).emit(event, payload);
    } catch (error) {
        console.error(`Socket emit ${event} failed:`, error.message);
    }
};

module.exports = {
    initSocket,
    getIO,
    emitToRoom,
    disconnectRoom,
    activeSocketCount,
    closeSocketServer,
    canAccessEmergency,
};
