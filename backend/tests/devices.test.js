const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const request = require("supertest");

const app = require("../src/app");
const Device = require("../src/modules/devices/device.model");
const Notification = require("../src/modules/notifications/notification.model");
const { notify } = require("../src/modules/notifications/notification.service");
const { pushNotification, CHUNK_SIZE } = require("../src/services/push");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const { auth, createPatient } = require("./helpers/factory");

// A stand-in for https://exp.host/--/api/v2/push/send. Each test decides
// how it answers; every request body is recorded.
const fakeExpo = {
    server: null,
    requests: [],
    respond: (messages) => ({
        status: 200,
        body: { data: messages.map(() => ({ status: "ok", id: "ticket" })) },
    }),
};

const token = (suffix) => `ExponentPushToken[test${suffix}abcdefgh]`;

const waitFor = async (predicate, timeoutMs = 3000) => {
    const started = Date.now();
    while (!predicate()) {
        if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting");
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
};

const register = (user, body) =>
    request(app).post("/api/devices").set(auth(user.token)).send(body);

before(async () => {
    await connectTestDatabase();

    fakeExpo.server = http.createServer((req, res) => {
        let raw = "";
        req.on("data", (part) => (raw += part));
        req.on("end", () => {
            const messages = JSON.parse(raw);
            fakeExpo.requests.push({ headers: req.headers, messages });
            const { status, body } = fakeExpo.respond(messages);
            res.writeHead(status, { "Content-Type": "application/json" });
            res.end(JSON.stringify(body));
        });
    });

    await new Promise((resolve) => fakeExpo.server.listen(0, "127.0.0.1", resolve));
    process.env.EXPO_PUSH_URL = `http://127.0.0.1:${fakeExpo.server.address().port}/push/send`;
});

beforeEach(async () => {
    await clearTestDatabase();
    fakeExpo.requests = [];
    fakeExpo.respond = (messages) => ({
        status: 200,
        body: { data: messages.map(() => ({ status: "ok", id: "ticket" })) },
    });
});

after(async () => {
    delete process.env.EXPO_PUSH_URL;
    await new Promise((resolve) => fakeExpo.server.close(resolve));
    await closeTestDatabase();
});

describe("Device registration", () => {
    it("registers an Expo push token for the signed-in user", async () => {
        const patient = await createPatient();

        const response = await register(patient, { platform: "android", expoPushToken: token(1) });

        assert.equal(response.status, 200);
        assert.equal(response.body.data.platform, "android");
        assert.equal(String(response.body.data.userId), String(patient.userId));
        assert.equal(await Device.countDocuments(), 1);
    });

    it("requires authentication", async () => {
        await request(app)
            .post("/api/devices")
            .send({ platform: "ios", expoPushToken: token(1) })
            .expect(401);
    });

    it("rejects an unknown platform and a malformed token", async () => {
        const patient = await createPatient();

        const response = await register(patient, { platform: "windows", expoPushToken: "abc" });

        assert.equal(response.status, 400);
        assert.ok(response.body.errors.platform);
        assert.ok(response.body.errors.expoPushToken);
        assert.equal(await Device.countDocuments(), 0);
    });

    it("is idempotent and moves a token to whoever signed in last", async () => {
        const first = await createPatient();
        const second = await createPatient();

        await register(first, { platform: "ios", expoPushToken: token(1) }).expect(200);
        await register(first, { platform: "ios", expoPushToken: token(1) }).expect(200);
        assert.equal(await Device.countDocuments(), 1);

        await register(second, { platform: "ios", expoPushToken: token(1) }).expect(200);

        const devices = await Device.find().lean();
        assert.equal(devices.length, 1);
        assert.equal(String(devices[0].userId), String(second.userId));
    });

    it("lets only the owner remove a token", async () => {
        const owner = await createPatient();
        const other = await createPatient();
        await register(owner, { platform: "android", expoPushToken: token(1) }).expect(200);
        const path = `/api/devices/${encodeURIComponent(token(1))}`;

        const denied = await request(app).delete(path).set(auth(other.token));
        assert.equal(denied.status, 200);
        assert.equal(denied.body.data.removed, 0);
        assert.equal(await Device.countDocuments(), 1);

        const removed = await request(app).delete(path).set(auth(owner.token));
        assert.equal(removed.body.data.removed, 1);
        assert.equal(await Device.countDocuments(), 0);
    });
});

describe("Expo push sender", () => {
    it("pushes every stored notification to the user's phones", async () => {
        const patient = await createPatient();
        await register(patient, { platform: "android", expoPushToken: token(1) }).expect(200);

        const notification = await notify(patient.userId, {
            type: "PRESCRIPTION_ISSUED",
            title: "New prescription from your doctor",
            body: "Viral fever",
            data: { prescriptionId: "abc123" },
        });

        await waitFor(() => fakeExpo.requests.length === 1);
        const [message] = fakeExpo.requests[0].messages;

        assert.equal(message.to, token(1));
        assert.equal(message.title, "New prescription from your doctor");
        assert.equal(message.body, "Viral fever");
        assert.equal(message.data.prescriptionId, "abc123");
        assert.equal(message.data.notificationId, String(notification._id));
        assert.equal(message.data.type, "PRESCRIPTION_ISSUED");
        assert.equal(message.channelId, "default");
        assert.equal(message.priority, "default");
        assert.equal(message.sound, undefined);
    });

    it("sends CRITICAL notifications on the high-priority channel with sound", async () => {
        const patient = await createPatient();
        await register(patient, { platform: "ios", expoPushToken: token(1) }).expect(200);

        await notify(patient.userId, {
            type: "VITAL_ALERT",
            title: "Urgent: SpO2 85 % is outside the safe range",
            priority: "CRITICAL",
            data: { call: ["108", "112"] },
        });

        await waitFor(() => fakeExpo.requests.length === 1);
        const [message] = fakeExpo.requests[0].messages;

        assert.equal(message.channelId, "critical");
        assert.equal(message.priority, "high");
        assert.equal(message.sound, "default");
        assert.equal(message.interruptionLevel, "time-sensitive");
        assert.deepEqual(message.data.call, ["108", "112"]);
    });

    it("does nothing when the user has no registered phone", async () => {
        const patient = await createPatient();

        const result = await pushNotification(patient.userId, { title: "Hello" });

        assert.deepEqual(result, { sent: 0, failed: 0, removed: 0 });
        assert.equal(fakeExpo.requests.length, 0);
    });

    it("sends in chunks of 100", async () => {
        const patient = await createPatient();
        await Device.insertMany(
            Array.from({ length: 150 }, (_, i) => ({
                userId: patient.userId,
                platform: "android",
                expoPushToken: token(`n${i}`),
            }))
        );

        const result = await pushNotification(patient.userId, { title: "Batch" });

        assert.equal(CHUNK_SIZE, 100);
        assert.deepEqual(
            fakeExpo.requests.map((r) => r.messages.length),
            [100, 50]
        );
        assert.equal(result.sent, 150);
    });

    it("drops tokens Expo reports as DeviceNotRegistered", async () => {
        const patient = await createPatient();
        await register(patient, { platform: "android", expoPushToken: token(1) }).expect(200);
        await register(patient, { platform: "ios", expoPushToken: token(2) }).expect(200);

        fakeExpo.respond = (messages) => ({
            status: 200,
            body: {
                data: messages.map((message) =>
                    message.to === token(1)
                        ? {
                            status: "error",
                            message: "not registered",
                            details: { error: "DeviceNotRegistered" },
                        }
                        : { status: "ok", id: "ticket" }
                ),
            },
        });

        const result = await pushNotification(patient.userId, { title: "Hi" });

        assert.deepEqual(result, { sent: 1, failed: 1, removed: 1 });
        const remaining = await Device.find().lean();
        assert.deepEqual(remaining.map((d) => d.expoPushToken), [token(2)]);
    });

    it("never throws when Expo fails, and the notification is still stored", async () => {
        const patient = await createPatient();
        await register(patient, { platform: "android", expoPushToken: token(1) }).expect(200);
        fakeExpo.respond = () => ({ status: 500, body: { errors: [{ message: "boom" }] } });

        const result = await pushNotification(patient.userId, { title: "Hi" });
        assert.deepEqual(result, { sent: 0, failed: 1, removed: 0 });

        const stored = await notify(patient.userId, { type: "TEST", title: "Stored anyway" });
        assert.ok(stored);
        await waitFor(() => fakeExpo.requests.length === 2);
        assert.equal(await Notification.countDocuments({ userId: patient.userId }), 1);
        // A server error is not a reason to forget the phone.
        assert.equal(await Device.countDocuments(), 1);
    });

    it("never throws when Expo is unreachable", async () => {
        const patient = await createPatient();
        await register(patient, { platform: "android", expoPushToken: token(1) }).expect(200);
        const saved = process.env.EXPO_PUSH_URL;
        process.env.EXPO_PUSH_URL = "http://127.0.0.1:1/unreachable";

        try {
            const result = await pushNotification(patient.userId, { title: "Hi" });
            assert.equal(result.sent, 0);
            assert.equal(result.failed, 1);
        } finally {
            process.env.EXPO_PUSH_URL = saved;
        }
    });
});
