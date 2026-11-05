const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

let io;

const getUserFromToken = (token) => {
    if (!token || typeof token !== "string") {
        return null;
    }

    try {
        return jwt.verify(token, process.env.JWT_SECRET);
    } catch {
        return null;
    }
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
        // The patient, or the guardian who manages that dependant.
        const patient = await Patient.findOne({
            _id: emergency.patientId,
            $or: [{ userId: user.userId }, { managedBy: user.userId }],
        }).select("_id");

        return Boolean(patient);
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

    // Every socket must present a valid JWT: { auth: { token } }.
    io.use((socket, next) => {
        const user = getUserFromToken(socket.handshake.auth?.token);

        if (!user) {
            return next(new Error("Authentication required"));
        }

        socket.data.user = user;
        next();
    });

    io.on("connection", async (socket) => {
        const { user } = socket.data;

        console.log(`🔌 Socket connected: ${socket.id} (${user.role})`);

        // Personal notifications for every signed-in user.
        socket.join(`user:${user.userId}`);

        // Video consultation signalling (registered before any await, so
        // no early event is missed).
        const {
            registerConsultHandlers,
        } = require("../modules/consultations/consultation.socket");
        registerConsultHandlers(io, socket);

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
    canAccessEmergency,
};
