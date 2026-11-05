const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Message = require("../src/modules/messages/message.model");
const Notification = require("../src/modules/notifications/notification.model");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const { auth, createPatient, createDoctor } = require("./helpers/factory");
const { createAppointmentAt, createVideoCast } = require("./helpers/appointments");
const { startRealtimeServer, waitFor, receives } = require("./helpers/realtime");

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

const DAY = 86400000;

const send = (user, appointment, body) =>
    request(app)
        .post(`/api/appointments/${appointment._id}/messages`)
        .set(auth(user.token))
        .send({ body });

const list = (user, appointment, query = "") =>
    request(app)
        .get(`/api/appointments/${appointment._id}/messages${query}`)
        .set(auth(user.token));

describe("Appointment messages", () => {
    it("lets the patient and doctor talk, oldest message first", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 24 * 60, { status: "PENDING", mode: "IN_PERSON" });

        const first = await send(cast.patient, appointment, "  Should I fast before the visit?  ");
        assert.equal(first.status, 201);
        assert.equal(first.body.data.body, "Should I fast before the visit?");
        assert.equal(first.body.data.senderRole, "PATIENT");
        assert.equal(String(first.body.data.recipientUserId), cast.doctor.userId);

        const reply = await send(cast.doctor, appointment, "Yes, 8 hours please.");
        assert.equal(reply.status, 201);

        const thread = await list(cast.patient, appointment);
        assert.equal(thread.status, 200);
        assert.deepEqual(
            thread.body.data.items.map((m) => m.body),
            ["Should I fast before the visit?", "Yes, 8 hours please."]
        );
        assert.equal(thread.body.data.canSend, true);
        assert.equal(thread.body.data.role, "PATIENT");
    });

    it("keeps the thread private to the appointment's patient and doctor", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 60);
        const strangerPatient = await createPatient();
        const otherDoctor = await createDoctor(cast.hospital);

        for (const outsider of [strangerPatient, otherDoctor]) {
            assert.equal((await send(outsider, appointment, "hello")).status, 403);
            assert.equal((await list(outsider, appointment)).status, 403);
        }

        // Hospital staff can't read clinical conversations either.
        assert.equal((await list(cast.hospital, appointment)).status, 403);
        assert.equal((await send(cast.hospital, appointment, "hi")).status, 403);

        assert.equal((await list(cast.patient, { _id: "nope" })).status, 400);
    });

    it("validates the message text", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 60);

        for (const body of [undefined, "", "   ", 42]) {
            const response = await send(cast.patient, appointment, body);
            assert.equal(response.status, 400);
            assert.ok(response.body.errors.body);
        }

        assert.equal((await send(cast.patient, appointment, "x".repeat(2001))).status, 400);
        assert.equal((await send(cast.patient, appointment, "x".repeat(2000))).status, 201);
    });

    it("is open from booking until seven days after completion", async () => {
        const cast = await createVideoCast();

        const pending = await createAppointmentAt(cast, 60, { status: "PENDING" });
        assert.equal((await send(cast.patient, pending, "Booked!")).status, 201);

        const recentlyDone = await createAppointmentAt(cast, -6 * 24 * 60, {
            status: "COMPLETED",
            completedAt: new Date(Date.now() - 6 * DAY),
        });
        assert.equal((await send(cast.patient, recentlyDone, "Feeling better")).status, 201);

        const longDone = await createAppointmentAt(cast, -8 * 24 * 60, {
            status: "COMPLETED",
            completedAt: new Date(Date.now() - 8 * DAY),
        });
        await Message.create({
            appointmentId: longDone._id,
            senderUserId: cast.doctor.userId,
            senderRole: "DOCTOR",
            recipientUserId: cast.patient.userId,
            body: "Take care",
        });

        const closed = await send(cast.patient, longDone, "One more question");
        assert.equal(closed.status, 403);
        assert.match(closed.body.message, /7 days/);

        // The record is still readable.
        const history = await list(cast.patient, longDone);
        assert.equal(history.status, 200);
        assert.equal(history.body.data.canSend, false);
        assert.equal(history.body.data.items.length, 1);

        const cancelled = await createAppointmentAt(cast, 120, { status: "CANCELLED", isSlotHeld: false });
        assert.equal((await send(cast.doctor, cancelled, "hello")).status, 403);
    });

    it("has no edit or delete", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 60);
        const message = (await send(cast.patient, appointment, "hi")).body.data;

        const base = `/api/appointments/${appointment._id}/messages`;
        assert.equal((await request(app).put(`${base}/${message._id}`).set(auth(cast.patient.token)).send({ body: "x" })).status, 404);
        assert.equal((await request(app).delete(`${base}/${message._id}`).set(auth(cast.patient.token))).status, 404);
        assert.equal(await Message.countDocuments(), 1);
    });

    it("limits each person to 30 messages an hour per appointment", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 60);
        const other = await createAppointmentAt(cast, 120);
        const sent = (minutesAgo) => ({
            appointmentId: appointment._id,
            senderUserId: cast.patient.userId,
            senderRole: "PATIENT",
            recipientUserId: cast.doctor.userId,
            body: "earlier",
            createdAt: new Date(Date.now() - minutesAgo * 60000),
        });

        // 29 in the last hour, plus older ones that no longer count.
        await Message.insertMany([
            ...Array.from({ length: 29 }, () => sent(30)),
            ...Array.from({ length: 10 }, () => sent(90)),
        ]);

        assert.equal((await send(cast.patient, appointment, "30th")).status, 201);

        const limited = await send(cast.patient, appointment, "31st");
        assert.equal(limited.status, 429);

        // Per person and per appointment: the doctor and other threads are fine.
        assert.equal((await send(cast.doctor, appointment, "reply")).status, 201);
        assert.equal((await send(cast.patient, other, "different visit")).status, 201);
    });

    it("delivers live to the recipient and notifies them once per unread thread", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 60);
        const doctorClient = await realtime.openClient(cast.doctor.token);
        const outsiderClient = await realtime.openClient((await createPatient()).token);

        const live = waitFor(doctorClient, "message:new");
        const notified = waitFor(doctorClient, "notification");
        const outsiderHears = receives(outsiderClient, "message:new");

        await send(cast.patient, appointment, "Is my report ready?").expect(201);

        const message = await live;
        assert.equal(message.body, "Is my report ready?");
        assert.equal(String(message.appointmentId), String(appointment._id));

        const notification = await notified;
        assert.equal(notification.type, "MESSAGE_RECEIVED");
        assert.equal(String(notification.data.appointmentId), String(appointment._id));
        // The text itself stays out of the notification.
        assert.ok(!JSON.stringify(notification).includes("report ready"));

        assert.equal(await outsiderHears, false);

        await send(cast.patient, appointment, "Also, can I take it with food?").expect(201);
        assert.equal(
            await Notification.countDocuments({ userId: cast.doctor.userId, type: "MESSAGE_RECEIVED" }),
            1
        );
    });

    it("pages older messages with ?before", async () => {
        const cast = await createVideoCast();
        const appointment = await createAppointmentAt(cast, 60);
        const base = Date.now() - 50 * 60000;

        await Message.insertMany(
            Array.from({ length: 5 }, (_, i) => ({
                appointmentId: appointment._id,
                senderUserId: cast.patient.userId,
                senderRole: "PATIENT",
                recipientUserId: cast.doctor.userId,
                body: `m${i}`,
                createdAt: new Date(base + i * 60000),
            }))
        );

        const latest = await list(cast.doctor, appointment, "?limit=2");
        assert.deepEqual(latest.body.data.items.map((m) => m.body), ["m3", "m4"]);
        assert.equal(latest.body.data.hasMore, true);

        const older = await list(
            cast.doctor,
            appointment,
            `?limit=10&before=${encodeURIComponent(latest.body.data.items[0].createdAt)}`
        );
        assert.deepEqual(older.body.data.items.map((m) => m.body), ["m0", "m1", "m2"]);
        assert.equal(older.body.data.hasMore, false);
    });
});
