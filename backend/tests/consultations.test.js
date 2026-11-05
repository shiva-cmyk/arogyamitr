const { describe, it, before, after, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const request = require("supertest");

const app = require("../src/app");
const Appointment = require("../src/modules/appointments/appointment.model");
const Consultation = require("../src/modules/consultations/consultation.model");
const { buildIceServers, STUN_URLS } = require("../src/modules/consultations/consultation.ice");
const { localDateOf } = require("../src/utils/zonedTime");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const {
    auth,
    createPatient,
    createHospital,
    createDoctor,
} = require("./helpers/factory");
const { createAppointmentAt, createVideoCast } = require("./helpers/appointments");
const {
    startRealtimeServer,
    waitFor,
    receives,
    emitAck,
} = require("./helpers/realtime");

let realtime;

before(async () => {
    await connectTestDatabase();
    realtime = await startRealtimeServer();
});
beforeEach(clearTestDatabase);
after(async () => {
    await realtime.stop();
    await closeTestDatabase();
});

const consent = (patient, appointment) =>
    request(app)
        .post(`/api/consultations/${appointment._id}/consent`)
        .set(auth(patient.token))
        .send({ consent: true });

const join = (client, appointment) =>
    emitAck(client, "consult:join", { appointmentId: String(appointment._id) });

// Both sides in the room, patient first.
const joinBoth = async (cast, appointment) => {
    await consent(cast.patient, appointment).expect(200);

    const patientClient = await realtime.openClient(cast.patient.token);
    const doctorClient = await realtime.openClient(cast.doctor.token);

    const patientJoin = await join(patientClient, appointment);
    assert.equal(patientJoin.success, true, JSON.stringify(patientJoin));

    const peerJoined = waitFor(patientClient, "consult:peer-joined");
    const doctorJoin = await join(doctorClient, appointment);
    assert.equal(doctorJoin.success, true, JSON.stringify(doctorJoin));
    assert.equal((await peerJoined).role, "DOCTOR");

    return { patientClient, doctorClient, doctorJoin };
};

describe("Booking a video consultation", () => {
    const EVERY_DAY = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"].map(
        (day) => ({ day, startTime: "09:00", endTime: "12:00" })
    );

    const firstSlot = async (doctor) => {
        const date = localDateOf(new Date(Date.now() + 86400000), "Asia/Kolkata");
        const response = await request(app).get(`/api/doctors/${doctor.profile._id}/slots?date=${date}`);
        return response.body.data.slots[0].startAt;
    };

    const book = (patient, doctor, hospital, appointmentDate, mode) =>
        request(app)
            .post("/api/appointments")
            .set(auth(patient.token))
            .send({
                doctorId: doctor.profile._id,
                hospitalId: hospital.profile._id,
                appointmentDate,
                reason: "Palpitations",
                mode,
            });

    it("books VIDEO only with doctors who offer video, and defaults to IN_PERSON", async () => {
        const hospital = await createHospital();
        const inPersonOnly = await createDoctor(hospital, { consultationTimings: EVERY_DAY });
        const videoDoctor = await createDoctor(hospital, {
            consultationTimings: EVERY_DAY,
            offersVideo: true,
            slotDurationMinutes: 30,
        });
        const patient = await createPatient();

        const refused = await book(patient, inPersonOnly, hospital, await firstSlot(inPersonOnly), "VIDEO");
        assert.equal(refused.status, 400);
        assert.ok(refused.body.errors.mode);

        const defaulted = await book(patient, inPersonOnly, hospital, await firstSlot(inPersonOnly));
        assert.equal(defaulted.status, 201);
        assert.equal(defaulted.body.data.mode, "IN_PERSON");

        const video = await book(patient, videoDoctor, hospital, await firstSlot(videoDoctor), "VIDEO");
        assert.equal(video.status, 201);
        assert.equal(video.body.data.mode, "VIDEO");
        assert.equal(video.body.data.durationMinutes, 30);

        const invalid = await book(patient, videoDoctor, hospital, await firstSlot(videoDoctor), "PHONE");
        assert.equal(invalid.status, 400);
        assert.ok(invalid.body.errors.mode);
    });

    it("lists offersVideo in the public directory", async () => {
        const hospital = await createHospital();
        const doctor = await createDoctor(hospital, { offersVideo: true });

        const response = await request(app).get(`/api/doctors/${doctor.profile._id}`);
        assert.equal(response.body.data.offersVideo, true);
    });
});

describe("Joining a consultation room", () => {
    it("refuses anyone but the appointment's patient and doctor", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 5);
        const otherPatient = await createPatient();
        const otherDoctor = await createDoctor(cast.hospital, { offersVideo: true });

        for (const outsider of [otherPatient, otherDoctor, cast.hospital]) {
            const client = await realtime.openClient(outsider.token);
            const reply = await join(client, appointment);
            assert.equal(reply.success, false);
            assert.equal(reply.code, "NOT_PARTICIPANT");
        }
    });

    it("refuses appointments that are not confirmed", async () => {
        const cast = await createVideoCast();
        const doctorClient = await realtime.openClient(cast.doctor.token);

        for (const status of ["PENDING", "CANCELLED", "REJECTED", "COMPLETED"]) {
            const appointment = await createAppointmentAt(cast, 5, { status });
            const reply = await join(doctorClient, appointment);
            assert.equal(reply.success, false, status);
            assert.equal(reply.code, "NOT_CONFIRMED", status);
        }
    });

    it("refuses in-person appointments", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 5, { mode: "IN_PERSON" });
        const doctorClient = await realtime.openClient(cast.doctor.token);

        const reply = await join(doctorClient, appointment);
        assert.equal(reply.code, "NOT_VIDEO");
    });

    it("opens 15 minutes before the slot and closes 60 minutes after it ends", async () => {
        const cast = await createVideoCast();
        const doctorClient = await realtime.openClient(cast.doctor.token);

        // Starts in 20 minutes: 5 minutes too early.
        const early = await createAppointmentAt(cast, 20);
        assert.equal((await join(doctorClient, early)).code, "TOO_EARLY");

        // Starts in 14 minutes: open.
        const justOpen = await createAppointmentAt(cast, 14);
        assert.equal((await join(doctorClient, justOpen)).success, true);

        // 15-minute slot that started 74 minutes ago: still open (1 min left).
        const lateButOpen = await createAppointmentAt(cast, -74);
        assert.equal((await join(doctorClient, lateButOpen)).success, true);

        // Started 76 minutes ago: closed.
        const tooLate = await createAppointmentAt(cast, -76);
        assert.equal((await join(doctorClient, tooLate)).code, "TOO_LATE");
    });

    it("requires the patient's recorded consent before they can join", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 0);
        const patientClient = await realtime.openClient(cast.patient.token);

        const refused = await join(patientClient, appointment);
        assert.equal(refused.success, false);
        assert.equal(refused.code, "CONSENT_REQUIRED");

        // Consent must be an explicit true.
        const missing = await request(app)
            .post(`/api/consultations/${appointment._id}/consent`)
            .set(auth(cast.patient.token))
            .send({});
        assert.equal(missing.status, 400);
        assert.ok(missing.body.errors.consent);

        // Doctors can't consent on the patient's behalf.
        const byDoctor = await request(app)
            .post(`/api/consultations/${appointment._id}/consent`)
            .set(auth(cast.doctor.token))
            .send({ consent: true });
        assert.equal(byDoctor.status, 403);

        const recorded = await consent(cast.patient, appointment);
        assert.equal(recorded.status, 200);
        assert.ok(recorded.body.data.patientConsentRecordedAt);

        // Recording again keeps the first timestamp.
        const again = await consent(cast.patient, appointment);
        assert.equal(
            again.body.data.patientConsentRecordedAt,
            recorded.body.data.patientConsentRecordedAt
        );

        const allowed = await join(patientClient, appointment);
        assert.equal(allowed.success, true);
        assert.equal(allowed.role, "PATIENT");
    });

    it("does not record consent outside the call window", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 120);

        const response = await consent(cast.patient, appointment);
        assert.equal(response.status, 403);
    });

    it("keeps at most two participants: a second device replaces the first, outsiders are refused", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 0);
        const { patientClient, doctorClient } = await joinBoth(cast, appointment);

        // The doctor opens the call on a second device.
        const replaced = waitFor(doctorClient, "consult:replaced");
        const secondDevice = await realtime.openClient(cast.doctor.token);
        const reply = await join(secondDevice, appointment);

        assert.equal(reply.success, true);
        assert.deepEqual(reply.peers, ["PATIENT"]);
        assert.equal((await replaced).appointmentId, String(appointment._id));

        // The old device is out of the room: its signals go nowhere.
        const stale = await emitAck(doctorClient, "consult:signal", {
            appointmentId: String(appointment._id),
            data: { type: "offer", sdp: "x" },
        });
        assert.equal(stale.code, "NOT_JOINED");

        // A third person is refused outright.
        const stranger = await realtime.openClient((await createPatient()).token);
        assert.equal((await join(stranger, appointment)).code, "NOT_PARTICIPANT");

        // The new device and the patient can still talk.
        const offer = waitFor(patientClient, "consult:signal");
        await emitAck(secondDevice, "consult:signal", {
            appointmentId: String(appointment._id),
            data: { type: "offer", sdp: "v=0" },
        });
        assert.equal((await offer).from, "DOCTOR");
    });
});

describe("Signalling", () => {
    it("relays offers, answers and candidates only to the other participant", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 0);
        const other = await createAppointmentAt(
            { ...cast, patient: await createPatient() },
            0
        );
        const { patientClient, doctorClient } = await joinBoth(cast, appointment);

        // The same doctor in another consultation must hear nothing.
        const bystander = await realtime.openClient(cast.doctor.token);
        assert.equal((await join(bystander, other)).success, true);

        const id = String(appointment._id);
        const patientGetsOffer = waitFor(patientClient, "consult:signal");
        const doctorEcho = receives(doctorClient, "consult:signal");
        const bystanderHears = receives(bystander, "consult:signal");

        const sent = await emitAck(doctorClient, "consult:signal", {
            appointmentId: id,
            data: { type: "offer", sdp: "v=0 offer" },
        });
        assert.equal(sent.success, true);

        const offer = await patientGetsOffer;
        assert.deepEqual(offer, {
            appointmentId: id,
            from: "DOCTOR",
            data: { type: "offer", sdp: "v=0 offer" },
        });
        assert.equal(await doctorEcho, false, "sender must not get its own signal");
        assert.equal(await bystanderHears, false, "other rooms must not get the signal");

        const doctorGetsAnswer = waitFor(doctorClient, "consult:signal");
        await emitAck(patientClient, "consult:signal", {
            appointmentId: id,
            data: { type: "answer", sdp: "v=0 answer" },
        });
        assert.equal((await doctorGetsAnswer).data.type, "answer");

        const candidate = { candidate: "candidate:1 1 udp 2122260223 10.0.0.2 54400 typ host", sdpMid: "0" };
        const doctorGetsCandidate = waitFor(doctorClient, "consult:signal");
        await emitAck(patientClient, "consult:signal", { appointmentId: id, data: { candidate } });
        assert.deepEqual((await doctorGetsCandidate).data, { candidate });
    });

    it("refuses signals from sockets that haven't joined, and malformed signals", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 0);
        const id = String(appointment._id);
        const doctorClient = await realtime.openClient(cast.doctor.token);

        const notJoined = await emitAck(doctorClient, "consult:signal", {
            appointmentId: id,
            data: { type: "offer" },
        });
        assert.equal(notJoined.code, "NOT_JOINED");

        await join(doctorClient, appointment);

        for (const data of [null, "offer", [1, 2]]) {
            const reply = await emitAck(doctorClient, "consult:signal", { appointmentId: id, data });
            assert.equal(reply.code, "INVALID_SIGNAL");
        }

        const huge = await emitAck(doctorClient, "consult:signal", {
            appointmentId: id,
            data: { sdp: "x".repeat(70 * 1024) },
        });
        assert.equal(huge.code, "INVALID_SIGNAL");
    });
});

describe("Consultation record", () => {
    it("records join, start, leave, end and duration", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 0);
        const { patientClient, doctorClient } = await joinBoth(cast, appointment);

        const live = await Consultation.findOne({ appointmentId: appointment._id });
        assert.ok(live.patientJoinedAt);
        assert.ok(live.doctorJoinedAt);
        assert.ok(live.startedAt, "starts when both are in the room");
        assert.equal(live.endedAt, null);
        assert.equal(live.participants.length, 2);

        const peerLeft = waitFor(doctorClient, "consult:peer-left");
        const left = await emitAck(patientClient, "consult:leave", {
            appointmentId: String(appointment._id),
        });
        assert.equal(left.success, true);
        assert.equal((await peerLeft).role, "PATIENT");

        const ended = await Consultation.findOne({ appointmentId: appointment._id });
        assert.ok(ended.endedAt >= ended.startedAt);
        assert.equal(typeof ended.durationSeconds, "number");
        assert.ok(ended.durationSeconds >= 0);

        const patientSession = ended.participants.find((p) => p.role === "PATIENT");
        assert.ok(patientSession.leftAt);
        assert.equal(
            ended.participants.find((p) => p.role === "DOCTOR").leftAt,
            null
        );

        // A disconnect counts as leaving too.
        doctorClient.close();
        await new Promise((resolve) => setTimeout(resolve, 200));
        const closed = await Consultation.findOne({ appointmentId: appointment._id });
        assert.ok(closed.participants.every((p) => p.leftAt));
    });

    it("does not start the clock when only one side joins", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 0);
        const doctorClient = await realtime.openClient(cast.doctor.token);

        await join(doctorClient, appointment);
        await emitAck(doctorClient, "consult:leave", { appointmentId: String(appointment._id) });

        const record = await Consultation.findOne({ appointmentId: appointment._id });
        assert.ok(record.doctorJoinedAt);
        assert.equal(record.patientJoinedAt, null);
        assert.equal(record.startedAt, null);
        assert.equal(record.durationSeconds, null);
    });

    it("lets the doctor confirm identity, keep notes and complete from the call", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 0);
        const base = `/api/consultations/${appointment._id}`;

        // Identity can't be confirmed before the patient has joined.
        const tooSoon = await request(app)
            .post(`${base}/identity`)
            .set(auth(cast.doctor.token))
            .send({ confirmed: true });
        assert.equal(tooSoon.status, 409);

        const { patientClient } = await joinBoth(cast, appointment);

        // The patient can't confirm their own identity for the doctor.
        const byPatient = await request(app)
            .post(`${base}/identity`)
            .set(auth(cast.patient.token))
            .send({ confirmed: true });
        assert.equal(byPatient.status, 403);

        // Completing a call that happened needs the identity check first.
        const unconfirmed = await request(app)
            .post(`${base}/complete`)
            .set(auth(cast.doctor.token))
            .send({});
        assert.equal(unconfirmed.status, 409);

        const confirmed = await request(app)
            .post(`${base}/identity`)
            .set(auth(cast.doctor.token))
            .send({ confirmed: true });
        assert.equal(confirmed.status, 200);
        assert.ok(confirmed.body.data.patientIdentityConfirmedAt);

        const notes = await request(app)
            .put(`${base}/notes`)
            .set(auth(cast.doctor.token))
            .send({ doctorNotes: "BP 138/86 on home cuff. No chest pain." });
        assert.equal(notes.status, 200);
        assert.equal(notes.body.data.doctorNotes, "BP 138/86 on home cuff. No chest pain.");

        const tooLong = await request(app)
            .put(`${base}/notes`)
            .set(auth(cast.doctor.token))
            .send({ doctorNotes: "x".repeat(2001) });
        assert.equal(tooLong.status, 400);

        // The patient's view never includes the doctor's working notes.
        const patientView = await request(app).get(base).set(auth(cast.patient.token));
        assert.equal(patientView.status, 200);
        assert.equal(patientView.body.data.role, "PATIENT");
        assert.equal(patientView.body.data.window.canJoin, true);
        assert.equal(patientView.body.data.consultation.doctorNotes, undefined);

        const ended = waitFor(patientClient, "consult:ended");
        const completed = await request(app)
            .post(`${base}/complete`)
            .set(auth(cast.doctor.token))
            .send({ doctorNotes: "Continue current dose. Review in 4 weeks." });
        assert.equal(completed.status, 200);
        assert.equal(completed.body.data.appointment.status, "COMPLETED");
        assert.ok(completed.body.data.consultation.endedAt);
        assert.equal((await ended).appointmentId, String(appointment._id));

        const stored = await Appointment.findById(appointment._id);
        assert.equal(stored.status, "COMPLETED");
        assert.ok(stored.completedAt);
        assert.equal(stored.doctorNotes, "Continue current dose. Review in 4 weeks.");

        // Once completed, the window reports why the room is closed.
        const after = await request(app).get(base).set(auth(cast.doctor.token));
        assert.equal(after.body.data.window.canJoin, false);
        assert.equal(after.body.data.window.reason.code, "NOT_CONFIRMED");
    });

    it("hides consultations from other users and rejects in-person appointments", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 0);
        const inPerson = await createAppointmentAt(cast, 30, { mode: "IN_PERSON" });
        const stranger = await createPatient();

        const forbidden = await request(app)
            .get(`/api/consultations/${appointment._id}`)
            .set(auth(stranger.token));
        assert.equal(forbidden.status, 403);

        const hospital = await request(app)
            .get(`/api/consultations/${appointment._id}`)
            .set(auth(cast.hospital.token));
        assert.equal(hospital.status, 403);

        const notVideo = await request(app)
            .get(`/api/consultations/${inPerson._id}`)
            .set(auth(cast.doctor.token));
        assert.equal(notVideo.status, 400);

        const invalid = await request(app)
            .get("/api/consultations/not-an-id")
            .set(auth(cast.doctor.token));
        assert.equal(invalid.status, 400);
    });
});

describe("ICE servers", () => {
    let savedEnv;

    beforeEach(() => {
        savedEnv = { ...process.env };
    });

    afterEach(() => {
        for (const key of ["TURN_URLS", "TURN_SECRET", "TURN_TTL_SECONDS"]) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
    });

    it("returns STUN only, flagged relay:false, when no TURN is configured", () => {
        const result = buildIceServers("user1", { env: {} });

        assert.equal(result.relay, false);
        assert.deepEqual(result.iceServers, [{ urls: STUN_URLS }]);
        assert.equal(result.expiresAt, null);

        // A URL without a secret (or the reverse) is not a usable TURN.
        assert.equal(buildIceServers("u", { env: { TURN_URLS: "turn:t.example:3478" } }).relay, false);
        assert.equal(buildIceServers("u", { env: { TURN_SECRET: "s" } }).relay, false);
    });

    it("issues time-limited TURN REST credentials", () => {
        const now = new Date("2026-11-05T10:00:00Z");
        const env = {
            TURN_URLS: "turn:turn.example.in:3478?transport=udp, turns:turn.example.in:5349?transport=tcp",
            TURN_SECRET: "north-star-secret",
            TURN_TTL_SECONDS: "600",
        };

        const result = buildIceServers("665f1c2e9b1e8a0012345678", { now, env });
        const turn = result.iceServers[1];
        const expiry = Math.floor(now.getTime() / 1000) + 600;

        assert.equal(result.relay, true);
        assert.deepEqual(turn.urls, [
            "turn:turn.example.in:3478?transport=udp",
            "turns:turn.example.in:5349?transport=tcp",
        ]);
        assert.equal(turn.username, `${expiry}:665f1c2e9b1e8a0012345678`);
        assert.match(turn.username, /^\d{10}:[0-9a-f]{24}$/);
        assert.equal(
            turn.credential,
            crypto.createHmac("sha1", "north-star-secret").update(turn.username).digest("base64")
        );
        assert.equal(result.expiresAt.toISOString(), "2026-11-05T10:10:00.000Z");
    });

    it("defaults the credential lifetime to two hours", () => {
        const now = new Date("2026-11-05T10:00:00Z");
        const result = buildIceServers("u", {
            now,
            env: { TURN_URLS: "turn:t:3478", TURN_SECRET: "s" },
        });

        assert.equal(result.expiresAt.toISOString(), "2026-11-05T12:00:00.000Z");
    });

    it("serves credentials only to participants inside the call window", async () => {
        process.env.TURN_URLS = "turn:turn.example.in:3478";
        process.env.TURN_SECRET = "secret";

        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 5);
        const later = await createAppointmentAt(cast, 180);
        const url = `/api/consultations/${appointment._id}/ice-servers`;

        const ok = await request(app).get(url).set(auth(cast.patient.token));
        assert.equal(ok.status, 200);
        assert.equal(ok.body.data.relay, true);
        assert.equal(ok.body.data.iceServers[1].username.split(":")[1], cast.patient.userId);

        const stranger = await createPatient();
        assert.equal((await request(app).get(url).set(auth(stranger.token))).status, 403);

        const early = await request(app)
            .get(`/api/consultations/${later._id}/ice-servers`)
            .set(auth(cast.doctor.token));
        assert.equal(early.status, 403);

        delete process.env.TURN_URLS;
        const noTurn = await request(app).get(url).set(auth(cast.doctor.token));
        assert.equal(noTurn.body.data.relay, false);
        assert.equal(noTurn.body.data.iceServers.length, 1);
    });
});
