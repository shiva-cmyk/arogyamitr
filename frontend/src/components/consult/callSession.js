// One side of a peer-to-peer video consultation. Plain JavaScript (no
// React) so the WebRTC state machine is easy to follow:
//
//   join room (socket) -> doctor sends the offer when both are present ->
//   patient answers -> ICE candidates flow both ways -> media is direct.
//
// The doctor is always the offerer, so the two sides never offer at the
// same time ("glare"). On ICE failure the doctor restarts ICE with a new
// offer; the patient asks the doctor to do so.
//
// State carries either `message` (text from the server, shown as is) or
// `messageKey` (a translation key for text written here).

const JOIN_TIMEOUT_MS = 10000;
const DISCONNECT_GRACE_MS = 4000;
const MAX_RESTARTS = 3;

export class CallSession {
    constructor({ socket, appointmentId, role, stream, getIceServers, onChange }) {
        this.socket = socket;
        this.appointmentId = String(appointmentId);
        this.role = role;
        this.stream = stream;
        this.getIceServers = getIceServers;
        this.onChange = onChange;

        this.pc = null;
        this.pendingCandidates = [];
        this.iceServers = [];
        this.joined = false;
        this.stopped = false;
        this.restarts = 0;
        this.graceTimer = null;
        this.handlers = {};

        this.state = {
            status: "idle",
            peerPresent: false,
            remoteStream: null,
            relay: null,
            message: null,
            messageKey: null,
            code: null,
        };
    }

    set(patch) {
        if (this.stopped && !patch.final) return;
        const { final, ...rest } = patch;
        void final;
        this.state = { ...this.state, ...rest };
        this.onChange(this.state);
    }

    send(data) {
        this.socket.emit("consult:signal", { appointmentId: this.appointmentId, data });
    }

    async start() {
        this.bindSocket();

        if (this.socket.connected) {
            await this.join();
        } else {
            this.set({ status: "joining" });
            // The "connect" handler joins once the socket is up.
        }
    }

    async join() {
        this.set({ status: "joining", message: null, messageKey: null, code: null });

        try {
            const ice = await this.getIceServers();
            if (this.stopped) return;
            this.iceServers = ice.iceServers;
            this.set({ relay: ice.relay });
        } catch (error) {
            this.set({ status: "error", message: error.message, messageKey: null });
            return;
        }

        let reply;

        try {
            reply = await this.socket
                .timeout(JOIN_TIMEOUT_MS)
                .emitWithAck("consult:join", { appointmentId: this.appointmentId });
        } catch {
            reply = { success: false, messageKey: "consult:callErrors.noAnswer" };
        }

        if (this.stopped) {
            // Unmounted while joining: make sure the server lets go too.
            if (reply?.success) {
                this.socket.emit("consult:leave", { appointmentId: this.appointmentId });
            }
            return;
        }

        if (!reply?.success) {
            this.set({
                status: "error",
                message: reply?.message || null,
                messageKey: reply?.messageKey || null,
                code: reply?.code || null,
            });
            return;
        }

        this.joined = true;
        const peerPresent = reply.peers.length > 0;
        this.set({ status: peerPresent ? "connecting" : "waiting", peerPresent });

        if (peerPresent && this.role === "DOCTOR") {
            await this.call();
        }
    }

    bindSocket() {
        const on = (event, handler) => {
            this.handlers[event] = handler;
            this.socket.on(event, handler);
        };
        const mine = (payload) => payload?.appointmentId === this.appointmentId;

        // Socket.IO reconnected (new socket id): the server dropped us, so join again.
        on("connect", () => {
            if (this.stopped) return;
            this.closePeer();
            this.join();
        });

        on("disconnect", () => {
            if (this.joined && !this.stopped) {
                this.joined = false;
                this.set({ status: "reconnecting", message: null, messageKey: "consult:callErrors.lostServer" });
            }
        });

        on("consult:peer-joined", (payload) => {
            if (!mine(payload)) return;
            this.closePeer();
            this.set({ peerPresent: true, status: "connecting", remoteStream: null });
            if (this.role === "DOCTOR") this.call();
        });

        on("consult:peer-left", (payload) => {
            if (!mine(payload)) return;
            this.closePeer();
            this.set({ peerPresent: false, status: "waiting", remoteStream: null });
        });

        on("consult:signal", (payload) => {
            if (!mine(payload)) return;
            this.handleSignal(payload.data).catch((error) =>
                console.warn("Signal handling failed:", error)
            );
        });

        on("consult:ended", (payload) => {
            if (!mine(payload)) return;
            this.finish("ended");
        });

        on("consult:replaced", (payload) => {
            if (!mine(payload)) return;
            this.joined = false;
            this.finish("replaced");
        });
    }

    unbindSocket() {
        Object.entries(this.handlers).forEach(([event, handler]) => this.socket.off(event, handler));
        this.handlers = {};
    }

    createPeer() {
        const pc = new RTCPeerConnection({ iceServers: this.iceServers });
        const tracks = this.stream ? this.stream.getTracks() : [];

        tracks.forEach((track) => pc.addTrack(track, this.stream));

        // Still receive what we can't send (e.g. no camera on this device).
        if (this.role === "DOCTOR") {
            ["audio", "video"].forEach((kind) => {
                if (!tracks.some((track) => track.kind === kind)) {
                    pc.addTransceiver(kind, { direction: "recvonly" });
                }
            });
        }

        pc.onicecandidate = (event) => {
            if (event.candidate) this.send({ candidate: event.candidate.toJSON() });
        };

        pc.ontrack = (event) => {
            const [remote] = event.streams;
            const current = this.state.remoteStream;

            if (remote) {
                if (remote !== current) this.set({ remoteStream: remote });
            } else {
                const stream = current || new MediaStream();
                stream.addTrack(event.track);
                this.set({ remoteStream: stream });
            }
        };

        pc.onconnectionstatechange = () => this.onConnectionState(pc);

        this.pc = pc;
        this.pendingCandidates = [];
        return pc;
    }

    closePeer() {
        clearTimeout(this.graceTimer);

        if (this.pc) {
            this.pc.onicecandidate = null;
            this.pc.ontrack = null;
            this.pc.onconnectionstatechange = null;
            this.pc.close();
            this.pc = null;
        }

        this.pendingCandidates = [];
    }

    onConnectionState(pc) {
        if (pc !== this.pc) return;

        switch (pc.connectionState) {
            case "connected":
                clearTimeout(this.graceTimer);
                this.restarts = 0;
                this.set({ status: "connected", message: null, messageKey: null });
                break;
            case "disconnected":
                // Often recovers by itself (a Wi-Fi blip); restart if not.
                this.set({ status: "reconnecting" });
                clearTimeout(this.graceTimer);
                this.graceTimer = setTimeout(() => {
                    if (this.pc === pc && pc.connectionState === "disconnected") this.restartIce();
                }, DISCONNECT_GRACE_MS);
                break;
            case "failed":
                this.restartIce();
                break;
            default:
                break;
        }
    }

    // Recover from a broken network path without tearing down the call.
    restartIce() {
        if (this.stopped || !this.state.peerPresent) return;

        if (this.restarts >= MAX_RESTARTS) {
            this.set({
                status: "failed",
                message: null,
                messageKey: this.state.relay ? "consult:callErrors.restartFailed" : "consult:callErrors.noRelay",
            });
            return;
        }

        this.restarts += 1;
        this.set({ status: "reconnecting" });

        if (this.role === "DOCTOR") {
            this.call({ iceRestart: true }).catch((error) => console.warn("ICE restart failed:", error));
        } else {
            this.send({ type: "restart-request" });
        }
    }

    // Manual "Try again" after a failure.
    retry() {
        this.restarts = 0;

        if (!this.joined) {
            this.closePeer();
            this.join();
            return;
        }

        this.restartIce();
    }

    // Doctor only: create (or refresh) the offer.
    async call({ iceRestart = false } = {}) {
        if (this.stopped) return;

        const pc = this.pc || this.createPeer();

        if (iceRestart) pc.restartIce();

        const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
        if (pc !== this.pc) return;

        await pc.setLocalDescription(offer);
        this.send({ type: "offer", sdp: offer.sdp });
    }

    async flushCandidates(pc) {
        const queued = this.pendingCandidates;
        this.pendingCandidates = [];

        for (const candidate of queued) {
            await pc.addIceCandidate(candidate).catch(() => {});
        }
    }

    async handleSignal(data) {
        if (this.stopped || !data) return;

        if (data.type === "offer" && this.role === "PATIENT") {
            const pc = this.pc || this.createPeer();
            await pc.setRemoteDescription({ type: "offer", sdp: data.sdp });
            await this.flushCandidates(pc);

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            this.send({ type: "answer", sdp: answer.sdp });

            if (this.state.status !== "connected") this.set({ status: "connecting" });
            return;
        }

        if (data.type === "answer" && this.role === "DOCTOR") {
            const pc = this.pc;
            if (!pc || pc.signalingState !== "have-local-offer") return;

            await pc.setRemoteDescription({ type: "answer", sdp: data.sdp });
            await this.flushCandidates(pc);
            return;
        }

        if (data.type === "restart-request" && this.role === "DOCTOR") {
            await this.call({ iceRestart: Boolean(this.pc) });
            return;
        }

        if (data.candidate) {
            const pc = this.pc;

            if (pc?.remoteDescription) {
                await pc.addIceCandidate(data.candidate).catch(() => {});
            } else {
                this.pendingCandidates.push(data.candidate);
            }
        }
    }

    finish(status) {
        this.closePeer();
        this.unbindSocket();
        this.set({ status, remoteStream: null, peerPresent: false, final: true });
        this.stopped = true;
    }

    // Hang up (or unmount).
    leave(status = "left") {
        if (this.stopped) return;

        if (this.joined && this.socket.connected) {
            this.socket.emit("consult:leave", { appointmentId: this.appointmentId });
        }

        this.joined = false;
        this.finish(status);
    }
}
