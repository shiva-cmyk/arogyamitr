// WebRTC signalling for video consultations. Media flows peer to peer; the
// server only relays SDP offers/answers and ICE candidates between the
// appointment's patient and doctor.
//
// Events (client -> server, each with an ack callback):
//   consult:join   { appointmentId }        -> { success, role, peers, window }
//   consult:signal { appointmentId, data }  -> relayed to the other side only
//   consult:leave  { appointmentId }
// Events (server -> client):
//   consult:peer-joined { appointmentId, role }
//   consult:peer-left   { appointmentId, role }
//   consult:signal      { appointmentId, from, data }
//   consult:replaced    { appointmentId }   same user joined from elsewhere
//   consult:ended       { appointmentId }   doctor completed the consultation
const Consultation = require("./consultation.model");
const { consultError, roomFor, getCallContext } = require("./consultation.access");
const { markJoined, markLeft } = require("./consultation.service");

// One patient and one doctor.
const MAX_PARTICIPANTS = 2;

// SDP offers are a few KB; anything far larger is not signalling.
const MAX_SIGNAL_BYTES = 64 * 1024;

const replyFn = (ack) => (typeof ack === "function" ? ack : () => {});

const failure = (error, fallback) => ({
    success: false,
    code: error.code || "ERROR",
    message: error.statusCode ? error.message : fallback,
});

const idFrom = (payload) =>
    payload && typeof payload === "object" ? String(payload.appointmentId || "") : "";

// Leaves the socket's current consultation, if any, and tells the peer.
const leaveConsult = async (io, socket) => {
    const current = socket.data.consult;

    if (!current) {
        return;
    }

    socket.data.consult = null;

    const room = roomFor(current.appointmentId);
    socket.leave(room);

    const remaining = await io.in(room).fetchSockets();

    try {
        await markLeft(current.appointmentId, {
            userId: socket.data.user.userId,
            wasPair: remaining.length > 0,
        });
    } catch (error) {
        console.error("consult leave record failed:", error.message);
    }

    io.to(room).emit("consult:peer-left", {
        appointmentId: current.appointmentId,
        role: current.role,
    });
};

const join = async (io, socket, payload) => {
    const { user } = socket.data;
    const appointmentId = idFrom(payload);
    const { appointment, role, window } = await getCallContext(user, appointmentId);

    // Guideline requirement: the patient consents before the call starts.
    if (role === "PATIENT") {
        const consultation = await Consultation.findOne({
            appointmentId: appointment._id,
        }).select("patientConsentRecordedAt");

        if (!consultation?.patientConsentRecordedAt) {
            throw consultError(
                "Please consent to the video consultation before joining",
                403,
                "CONSENT_REQUIRED"
            );
        }
    }

    const room = roomFor(appointmentId);

    if (socket.data.consult && socket.data.consult.appointmentId !== appointmentId) {
        await leaveConsult(io, socket);
    }

    const occupants = (await io.in(room).fetchSockets()).filter(
        (other) => other.id !== socket.id
    );

    // The same person joining again (new tab, phone after laptop, or a
    // reconnect before the old socket timed out): the newest one wins.
    for (const stale of occupants.filter((other) => other.data.user?.userId === user.userId)) {
        stale.emit("consult:replaced", { appointmentId });
        stale.leave(room);
        stale.data.consult = null;

        await markLeft(appointmentId, { userId: user.userId, wasPair: occupants.length > 1 });
        io.to(room).emit("consult:peer-left", { appointmentId, role });
    }

    const peers = occupants.filter((other) => other.data.user?.userId !== user.userId);

    if (peers.length >= MAX_PARTICIPANTS) {
        throw consultError("This consultation already has two participants", 409, "ROOM_FULL");
    }

    const alreadyHere = socket.rooms.has(room);

    socket.join(room);
    socket.data.consult = {
        appointmentId,
        role,
        closesAt: window.closesAt.getTime(),
    };

    if (!alreadyHere) {
        await markJoined(appointment, {
            role,
            userId: user.userId,
            peerPresent: peers.length > 0,
        });
        socket.to(room).emit("consult:peer-joined", { appointmentId, role });
    }

    return {
        success: true,
        role,
        peers: peers.map((peer) => peer.data.consult?.role).filter(Boolean),
        window,
    };
};

const signal = (socket, payload) => {
    const appointmentId = idFrom(payload);
    const current = socket.data.consult;
    const room = roomFor(appointmentId);

    if (!current || current.appointmentId !== appointmentId || !socket.rooms.has(room)) {
        throw consultError("Join the consultation before signalling", 403, "NOT_JOINED");
    }

    if (Date.now() > current.closesAt) {
        throw consultError("The consultation window has closed", 403, "TOO_LATE");
    }

    const data = payload.data;

    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw consultError("Signal data must be an object", 400, "INVALID_SIGNAL");
    }

    if (Buffer.byteLength(JSON.stringify(data)) > MAX_SIGNAL_BYTES) {
        throw consultError("Signal is too large", 400, "INVALID_SIGNAL");
    }

    // socket.to() excludes the sender, so only the other participant gets it.
    socket.to(room).emit("consult:signal", {
        appointmentId,
        from: current.role,
        data,
    });

    return { success: true };
};

const registerConsultHandlers = (io, socket) => {
    socket.on("consult:join", async (payload, ack) => {
        const reply = replyFn(ack);

        try {
            reply(await join(io, socket, payload));
        } catch (error) {
            if (!error.statusCode) {
                console.error("consult:join failed:", error.message);
            }
            reply(failure(error, "Could not join the consultation"));
        }
    });

    socket.on("consult:signal", (payload, ack) => {
        const reply = replyFn(ack);

        try {
            reply(signal(socket, payload));
        } catch (error) {
            reply(failure(error, "Could not send signal"));
        }
    });

    socket.on("consult:leave", async (payload, ack) => {
        const reply = replyFn(ack);

        try {
            if (socket.data.consult?.appointmentId === idFrom(payload)) {
                await leaveConsult(io, socket);
            }
            reply({ success: true });
        } catch (error) {
            console.error("consult:leave failed:", error.message);
            reply(failure(error, "Could not leave the consultation"));
        }
    });

    socket.on("disconnect", () => {
        leaveConsult(io, socket).catch((error) =>
            console.error("consult disconnect cleanup failed:", error.message)
        );
    });
};

module.exports = {
    MAX_PARTICIPANTS,
    MAX_SIGNAL_BYTES,
    registerConsultHandlers,
};
