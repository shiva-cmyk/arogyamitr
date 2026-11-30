const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");

const app = require("../src/app");
const { WearableConnection, OAuthState } = require("../src/modules/wearables/wearable.model");
const { Vital, VitalAlert } = require("../src/modules/vitals/vital.model");
const { drainQueue, syncWithings, runWearableSweep } = require("../src/modules/wearables/wearable.service");
const withings = require("../src/modules/wearables/providers/withings");
const terra = require("../src/modules/wearables/providers/terra");
const { eraseAccount } = require("../src/modules/privacy/privacy.service");
const { connectTestDatabase, clearTestDatabase, closeTestDatabase } = require("./helpers/db");
const { auth, createPatient } = require("./helpers/factory");
const { startFakeWearables } = require("./helpers/fakeWearables");

const ENV = {
    WITHINGS_CLIENT_ID: "withings-client",
    WITHINGS_CLIENT_SECRET: "withings-secret",
    WITHINGS_REDIRECT_URI: "https://api.example.test/api/wearables/withings/callback",
    TERRA_DEV_ID: "terra-dev",
    TERRA_API_KEY: "terra-key",
    TERRA_WEBHOOK_SECRET: "terra-signing-secret",
    PUBLIC_API_URL: "https://api.example.test",
};

let fake;

const configure = () => {
    Object.assign(process.env, ENV, { WITHINGS_API_URL: fake.url, TERRA_API_URL: fake.url });
};

const unconfigure = () => {
    for (const key of Object.keys(ENV)) delete process.env[key];
};

before(async () => {
    await connectTestDatabase();
    fake = await startFakeWearables();
});
beforeEach(async () => {
    await clearTestDatabase();
    configure();
    fake.state.measuregrps = [];
    fake.state.activities = [];
    fake.state.sleepSeries = [];
    fake.state.subscriptions.length = 0;
    fake.state.revoked.length = 0;
    fake.state.deauthenticated.length = 0;
    fake.state.refuseRefresh = false;
});
after(async () => {
    unconfigure();
    await drainQueue();
    await fake.close();
    await closeTestDatabase();
});

const minutesAgo = (m) => new Date(Date.now() - m * 60000);
const epoch = (date) => Math.floor(date.getTime() / 1000);

// BP 148/92 + pulse 80 from a cuff, and an SpO2 87 from a watch.
const bpGroup = (grpid, at = minutesAgo(10)) => ({
    grpid,
    date: epoch(at),
    category: 1,
    model: "BPM Connect",
    measures: [
        { value: 148, type: 10, unit: 0 },
        { value: 92, type: 9, unit: 0 },
        { value: 80, type: 11, unit: 0 },
    ],
});
const spo2Group = (grpid, at = minutesAgo(5)) => ({ grpid, date: epoch(at), category: 1, measures: [{ value: 87, type: 54, unit: 0 }] });

const cookieFrom = (response) => (response.headers["set-cookie"] || []).map((c) => c.split(";")[0]).join("; ");
const stateFrom = (url) => new URL(url).searchParams.get("state");
const redirectParams = (response) => new URL(response.headers.location).searchParams;

const startConnect = async (patient, provider = "withings") => {
    const response = await request(app).post(`/api/wearables/${provider}/connect`).set(auth(patient.token));
    assert.equal(response.status, 200, JSON.stringify(response.body));
    return { url: response.body.data.url, cookie: cookieFrom(response) };
};

const connectWithings = async (patient, userid = "1001") => {
    const { url, cookie } = await startConnect(patient);
    const response = await request(app)
        .get(`/api/wearables/withings/callback?state=${encodeURIComponent(stateFrom(url))}&code=${fake.authorise(userid)}`)
        .set("Cookie", cookie);
    await drainQueue();
    return response;
};

const terraPost = (event, { secret = ENV.TERRA_WEBHOOK_SECRET, timestamp } = {}) => {
    const body = JSON.stringify(event);
    return request(app)
        .post("/api/wearables/webhooks/terra")
        .set("Content-Type", "application/json")
        .set("terra-signature", terra.sign(body, secret, timestamp))
        .send(body);
};

const connectTerra = async (patient, terraUserId = "terra-user-1", provider = "GARMIN") => {
    const { url, cookie } = await startConnect(patient, "terra");
    const session = fake.state.widgetSessions.at(-1);
    const successUrl = new URL(session.auth_success_redirect_url);
    assert.equal(url.startsWith("https://widget.example.test/"), true);

    await terraPost({ type: "auth", status: "success", reference_id: session.reference_id, user: { user_id: terraUserId, provider, reference_id: session.reference_id } }).expect(200);
    await drainQueue();

    const callback = await request(app).get(`${successUrl.pathname}${successUrl.search}`).set("Cookie", cookie);
    return { callback, session };
};

describe("Wearable providers", () => {
    it("lists providers and answers 503 for one that is not configured", async () => {
        const patient = await createPatient();
        unconfigure();

        const list = await request(app).get("/api/wearables/providers").set(auth(patient.token)).expect(200);
        assert.deepEqual(list.body.data.map((p) => [p.provider, p.configured]), [["withings", false], ["terra", false]]);

        await request(app).post("/api/wearables/withings/connect").set(auth(patient.token)).expect(503);
        await request(app).post("/api/wearables/terra/connect").set(auth(patient.token)).expect(503);
        await request(app).post("/api/wearables/webhooks/terra").send("{}").expect(503);

        configure();
        const configured = await request(app).get("/api/wearables/providers").set(auth(patient.token)).expect(200);
        assert.ok(configured.body.data.every((p) => p.configured));
    });

    it("is for patients only", async () => {
        await request(app).get("/api/wearables/connections").expect(401);
        await request(app).post("/api/wearables/nope/connect").set(auth((await createPatient()).token)).expect(404);
    });
});

describe("Withings OAuth", () => {
    it("connects, stores encrypted tokens, subscribes and imports readings", async () => {
        const patient = await createPatient();
        fake.state.measuregrps = [bpGroup(1), spo2Group(2)];

        const { url, cookie } = await startConnect(patient);
        const authorize = new URL(url);
        assert.equal(authorize.pathname, "/oauth2_user/authorize2");
        assert.equal(authorize.searchParams.get("client_id"), ENV.WITHINGS_CLIENT_ID);
        assert.equal(authorize.searchParams.get("redirect_uri"), ENV.WITHINGS_REDIRECT_URI);
        assert.equal(authorize.searchParams.get("response_type"), "code");
        assert.match(cookie, /am_wearable_oauth=/);

        const callback = await request(app)
            .get(`/api/wearables/withings/callback?state=${encodeURIComponent(stateFrom(url))}&code=${fake.authorise("1001")}`)
            .set("Cookie", cookie)
            .expect(302);
        assert.equal(callback.headers.location, "http://localhost:5173/patient/health?connected=withings");
        await drainQueue();

        const raw = await mongoose.connection.collection("wearableconnections").findOne({});
        assert.equal(raw.status, "ACTIVE");
        assert.equal(raw.providerUserId, "1001");
        assert.match(raw.accessToken, /^enc:/);
        assert.match(raw.refreshToken, /^enc:/);

        // Subscribed to weight, temperature, BP/HR/SpO2, activity and sleep.
        assert.deepEqual(fake.state.subscriptions.map((s) => s.appli), [1, 2, 4, 16, 44]);
        assert.equal(fake.state.subscriptions[0].callbackurl, "https://api.example.test/api/wearables/webhooks/withings");

        const vitals = await Vital.find({}).sort({ type: 1 }).lean();
        assert.deepEqual(vitals.map((v) => [v.type, v.value ?? `${v.systolic}/${v.diastolic}`, v.source.kind, v.source.app]), [
            ["BLOOD_PRESSURE", "148/92", "CLINICAL_DEVICE", "WITHINGS"],
            ["HEART_RATE", 80, "CLINICAL_DEVICE", "WITHINGS"],
            ["SPO2", 87, "WEARABLE", "WITHINGS"],
        ]);
        // SpO2 87 is critical and fresh: alerted like any other reading.
        assert.ok(await VitalAlert.exists({ type: "SPO2", severity: "CRITICAL" }));

        const list = await request(app).get("/api/wearables/connections").set(auth(patient.token)).expect(200);
        assert.equal(list.body.data.length, 1);
        assert.equal(list.body.data[0].provider, "withings");
        assert.equal(list.body.data[0].readingsCount, 3);
        assert.ok(list.body.data[0].lastSyncAt);
        assert.doesNotMatch(JSON.stringify(list.body), /withings-access|withings-refresh|enc:/);
    });

    it("rejects a wrong, reused or expired state, and a different browser", async () => {
        const patient = await createPatient();

        const wrong = await request(app).get(`/api/wearables/withings/callback?state=nope&code=${fake.authorise("1")}`).expect(302);
        assert.equal(redirectParams(wrong).get("error"), "invalid_state");

        // Another browser (no cookie) with a valid state: refused, and the
        // state is spent.
        const first = await startConnect(patient);
        const otherBrowser = await request(app).get(`/api/wearables/withings/callback?state=${encodeURIComponent(stateFrom(first.url))}&code=${fake.authorise("1")}`);
        assert.equal(redirectParams(otherBrowser).get("error"), "invalid_state");
        const reuse = await request(app)
            .get(`/api/wearables/withings/callback?state=${encodeURIComponent(stateFrom(first.url))}&code=${fake.authorise("1")}`)
            .set("Cookie", first.cookie);
        assert.equal(redirectParams(reuse).get("error"), "invalid_state");

        // Reused after success.
        const second = await startConnect(patient);
        const path = `/api/wearables/withings/callback?state=${encodeURIComponent(stateFrom(second.url))}`;
        await request(app).get(`${path}&code=${fake.authorise("2")}`).set("Cookie", second.cookie).expect(302);
        const again = await request(app).get(`${path}&code=${fake.authorise("2")}`).set("Cookie", second.cookie);
        assert.equal(redirectParams(again).get("error"), "invalid_state");

        // Expired.
        const third = await startConnect(patient);
        await OAuthState.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
        const expired = await request(app)
            .get(`/api/wearables/withings/callback?state=${encodeURIComponent(stateFrom(third.url))}&code=${fake.authorise("3")}`)
            .set("Cookie", third.cookie);
        assert.equal(redirectParams(expired).get("error"), "expired");

        // Patient declined at Withings.
        const fourth = await startConnect(patient);
        const denied = await request(app)
            .get(`/api/wearables/withings/callback?state=${encodeURIComponent(stateFrom(fourth.url))}&error=access_denied`)
            .set("Cookie", fourth.cookie);
        assert.equal(redirectParams(denied).get("error"), "denied");

        await drainQueue();
        assert.equal(await WearableConnection.countDocuments({ providerUserId: { $in: ["1", "3"] } }), 0);
    });

    it("does not let a second patient take over a linked account", async () => {
        await connectWithings(await createPatient(), "555");
        const response = await connectWithings(await createPatient(), "555");
        assert.equal(redirectParams(response).get("error"), "already_linked");
        assert.equal(await WearableConnection.countDocuments({}), 1);
    });

    it("refreshes an expired token and retries after a 401", async () => {
        const patient = await createPatient();
        await connectWithings(patient, "77");
        const connection = await WearableConnection.findOne({});

        await WearableConnection.updateOne({ _id: connection._id }, { $set: { tokenExpiresAt: new Date(Date.now() - 1000), lastSyncAt: minutesAgo(120) } });
        fake.state.measuregrps = [bpGroup(10)];
        const refreshesBefore = fake.state.refreshCalls;

        const result = await syncWithings(connection._id);
        assert.equal(result.accepted, 2);
        assert.equal(fake.state.refreshCalls, refreshesBefore + 1);
        const refreshed = await WearableConnection.findById(connection._id).select("+accessToken +refreshToken");
        assert.ok(refreshed.tokenExpiresAt > new Date());
        assert.equal(fake.state.accessTokens.has(refreshed.accessToken), true);

        // Token revoked early: 401, refresh once, retry.
        fake.state.unauthorizeNextMeasure = true;
        fake.state.measuregrps = [bpGroup(11)];
        const retried = await syncWithings(connection._id);
        assert.equal(retried.accepted, 2);
        assert.equal(fake.state.refreshCalls, refreshesBefore + 2);
    });

    it("asks the patient to reconnect when the refresh token is refused", async () => {
        const patient = await createPatient();
        await connectWithings(patient, "78");
        const connection = await WearableConnection.findOne({});
        await WearableConnection.updateOne({ _id: connection._id }, { $set: { tokenExpiresAt: new Date(Date.now() - 1000) } });
        fake.state.refuseRefresh = true;

        assert.deepEqual(await syncWithings(connection._id), { error: "reauthorize" });
        const raw = await mongoose.connection.collection("wearableconnections").findOne({});
        assert.equal(raw.status, "ERROR");
        assert.equal(raw.lastSyncError, "reauthorize");
        assert.equal(raw.accessToken, undefined);
        assert.equal(raw.refreshToken, undefined);
    });

    it("syncs on a notification and never duplicates re-delivered data", async () => {
        const patient = await createPatient();
        await connectWithings(patient, "4242");
        fake.state.measuregrps = [bpGroup(20)];

        const notify = () =>
            request(app)
                .post("/api/wearables/webhooks/withings")
                .type("form")
                .send(`userid=4242&appli=4&startdate=${epoch(minutesAgo(30))}&enddate=${epoch(new Date())}`)
                .expect(200);

        await request(app).head("/api/wearables/webhooks/withings").expect(200);
        await notify();
        await drainQueue();
        await notify();
        await drainQueue();

        assert.equal(await Vital.countDocuments({}), 2);
        assert.equal((await WearableConnection.findOne({})).readingsCount, 2);

        // Unknown account: acknowledged, nothing happens.
        await request(app).post("/api/wearables/webhooks/withings").type("form").send("userid=999&appli=4").expect(200);
        await drainQueue();
    });

    it("marks the connection revoked when the patient unlinks us at Withings", async () => {
        await connectWithings(await createPatient(), "31");
        await request(app).post("/api/wearables/webhooks/withings").type("form").send("userid=31&appli=46&action=unlink").expect(200);
        await drainQueue();
        const raw = await mongoose.connection.collection("wearableconnections").findOne({});
        assert.equal(raw.status, "REVOKED");
        assert.equal(raw.accessToken, undefined);
    });

    it("disconnect revokes notifications and deletes the tokens", async () => {
        const patient = await createPatient();
        await connectWithings(patient, "88");
        const [connection] = (await request(app).get("/api/wearables/connections").set(auth(patient.token))).body.data;

        await request(app).delete(`/api/wearables/connections/${connection._id}`).set(auth((await createPatient()).token)).expect(404);

        const response = await request(app).delete(`/api/wearables/connections/${connection._id}`).set(auth(patient.token)).expect(200);
        assert.deepEqual(response.body.data, { deleted: true, providerRevoked: true });
        assert.deepEqual(fake.state.revoked.map((r) => r.appli), [1, 2, 4, 16, 44]);
        assert.equal(await WearableConnection.countDocuments({}), 0);
    });

    it("polls connections whose webhooks went quiet", async () => {
        await connectWithings(await createPatient(), "61");
        await WearableConnection.updateOne({}, { $set: { lastSyncAt: new Date(Date.now() - 7 * 3600 * 1000) } });
        fake.state.measuregrps = [bpGroup(30)];

        const summary = await runWearableSweep();
        assert.equal(summary.polled, 1);
        assert.equal(await Vital.countDocuments({}), 2);
    });
});

describe("Terra", () => {
    it("connects through the widget once both the auth webhook and the browser confirm", async () => {
        const patient = await createPatient();
        const { callback, session } = await connectTerra(patient);

        assert.equal(fake.state.widgetSessions.length, 1);
        assert.match(session.auth_success_redirect_url, /^https:\/\/api\.example\.test\/api\/wearables\/terra\/callback\?state=/);
        assert.equal(callback.headers.location, "http://localhost:5173/patient/health?connected=terra");

        const connection = await WearableConnection.findOne({}).select("+reference");
        assert.equal(connection.status, "ACTIVE");
        assert.equal(connection.providerUserId, "terra-user-1");
        assert.equal(connection.sourceName, "GARMIN");
        assert.equal(connection.reference, undefined);
    });

    it("stays pending when only the auth webhook arrives (link sent to someone else)", async () => {
        const patient = await createPatient();
        await startConnect(patient, "terra");
        const session = fake.state.widgetSessions.at(-1);
        await terraPost({ type: "auth", status: "success", reference_id: session.reference_id, user: { user_id: "victim", provider: "OURA" } }).expect(200);
        await drainQueue();

        assert.equal((await WearableConnection.findOne({})).status, "PENDING");

        // Data for it is ignored.
        await terraPost({ type: "body", user: { user_id: "victim", provider: "OURA" }, data: [{ oxygen_data: { saturation_samples: [{ timestamp: new Date().toISOString(), percentage: 90 }] } }] }).expect(200);
        await drainQueue();
        assert.equal(await Vital.countDocuments({}), 0);

        // After 24 h it is removed and Terra is told to drop the user.
        await WearableConnection.updateOne({}, { $set: { pendingExpiresAt: new Date(Date.now() - 1000) } });
        assert.equal((await runWearableSweep()).pendingRemoved, 1);
        assert.deepEqual(fake.state.deauthenticated, ["victim"]);
    });

    it("verifies the webhook signature", async () => {
        const event = { type: "body", user: { user_id: "x" }, data: [] };
        await terraPost(event, { secret: "wrong-secret" }).expect(401);
        await terraPost(event, { timestamp: Math.floor(Date.now() / 1000) - 7200 }).expect(401);
        await request(app).post("/api/wearables/webhooks/terra").set("Content-Type", "application/json").send(JSON.stringify(event)).expect(401);

        // Body altered after signing.
        const body = JSON.stringify(event);
        await request(app)
            .post("/api/wearables/webhooks/terra")
            .set("Content-Type", "application/json")
            .set("terra-signature", terra.sign(body, ENV.TERRA_WEBHOOK_SECRET))
            .send(body.replace("body", "sleep"))
            .expect(401);

        await terraPost(event).expect(200);
    });

    it("maps body, daily and sleep data, alerts on fresh readings and de-duplicates re-deliveries", async () => {
        const patient = await createPatient();
        await connectTerra(patient, "terra-user-2", "WITHINGS");

        const t = (m) => minutesAgo(m).toISOString();
        const body = {
            type: "body",
            user: { user_id: "terra-user-2", provider: "WITHINGS" },
            data: [
                {
                    metadata: { start_time: t(60), end_time: t(0) },
                    heart_data: { heart_rate_data: { detailed: { hr_samples: [{ timestamp: t(3), bpm: 72 }, { timestamp: t(3), bpm: 150 }] } } },
                    blood_pressure_data: { blood_pressure_samples: [{ timestamp: t(10), systolic_bp: 148, diastolic_bp: 92 }] },
                    oxygen_data: { saturation_samples: [{ timestamp: t(2), percentage: 87 }] },
                    temperature_data: { body_temperature_samples: [{ timestamp: t(20), temperature_celsius: 37.2 }] },
                    measurements_data: { measurements: [{ measurement_time: t(30), weight_kg: 70.46 }] },
                    glucose_data: { blood_glucose_samples: [{ timestamp: t(40), blood_glucose_mg_per_dL: 110 }] },
                },
            ],
        };
        const yesterday = new Date(Date.now() - 86400000);
        const day = new Date(yesterday.getTime() + 330 * 60000).toISOString().slice(0, 10);
        const daily = {
            type: "daily",
            user: { user_id: "terra-user-2", provider: "WITHINGS" },
            data: [{ metadata: { start_time: `${day}T00:00:00+05:30`, end_time: `${day}T23:59:59+05:30` }, distance_data: { steps: 8123 }, heart_rate_data: { summary: { resting_hr_bpm: 61 } } }],
        };
        const sleep = {
            type: "sleep",
            user: { user_id: "terra-user-2", provider: "WITHINGS" },
            data: [{
                metadata: { start_time: t(600), end_time: t(120) },
                sleep_durations_data: { asleep: { duration_asleep_state_seconds: 25200 } },
                respiration_data: { breaths_data: { avg_breaths_per_min: 14.2 } },
                heart_rate_data: { summary: { avg_hrv_rmssd: 41.6 } },
            }],
        };

        for (const event of [body, daily, sleep]) await terraPost(event).expect(200);
        await drainQueue();

        const vitals = await Vital.find({}).lean();
        const byType = Object.fromEntries(vitals.map((v) => [v.type, v]));
        assert.equal(byType.HEART_RATE.value, 150, "the most extreme sample of the minute is kept");
        assert.equal(vitals.filter((v) => v.type === "HEART_RATE").length, 1);
        assert.equal(byType.BLOOD_PRESSURE.systolic, 148);
        assert.equal(byType.BLOOD_PRESSURE.source.kind, "CLINICAL_DEVICE");
        assert.equal(byType.SPO2.value, 87);
        assert.equal(byType.SPO2.source.kind, "WEARABLE");
        assert.equal(byType.SPO2.source.device, "WITHINGS");
        assert.equal(byType.TEMPERATURE.value, 37.2);
        assert.equal(byType.WEIGHT.value, 70.5);
        assert.equal(byType.BLOOD_GLUCOSE.value, 110);
        assert.equal(byType.STEPS.value, 8123);
        assert.equal(byType.RESTING_HEART_RATE.value, 61);
        assert.equal(byType.SLEEP.value, 420);
        assert.equal(byType.RESPIRATORY_RATE.value, 14.2);
        assert.equal(byType.HRV.value, 42);
        assert.equal(vitals.length, 11);

        assert.ok(await VitalAlert.exists({ type: "SPO2", severity: "CRITICAL" }));

        for (const event of [body, daily, sleep]) await terraPost(event).expect(200);
        await drainQueue();
        assert.equal(await Vital.countDocuments({}), 11);
        assert.equal((await WearableConnection.findOne({})).readingsCount, 11);
    });

    it("does not alert on old readings and skips today's running step count", async () => {
        const patient = await createPatient();
        await connectTerra(patient, "terra-user-3");
        const old = new Date(Date.now() - 2 * 86400000).toISOString();
        const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

        await terraPost({ type: "body", user: { user_id: "terra-user-3" }, data: [{ oxygen_data: { saturation_samples: [{ timestamp: old, percentage: 80 }] } }] }).expect(200);
        await terraPost({ type: "daily", user: { user_id: "terra-user-3" }, data: [{ metadata: { start_time: `${today}T00:00:00+05:30`, end_time: new Date().toISOString() }, distance_data: { steps: 300 } }] }).expect(200);
        await drainQueue();

        assert.equal(await Vital.countDocuments({ type: "SPO2" }), 1);
        assert.equal(await Vital.countDocuments({ type: "STEPS" }), 0);
        assert.equal(await VitalAlert.countDocuments({}), 0);
    });

    it("handles deauth, reauth and disconnect", async () => {
        const patient = await createPatient();
        await connectTerra(patient, "old-id");

        await terraPost({ type: "user_reauth", status: "warning", old_user: { user_id: "old-id" }, new_user: { user_id: "new-id" } }).expect(200);
        await drainQueue();
        assert.equal((await WearableConnection.findOne({})).providerUserId, "new-id");

        const [connection] = (await request(app).get("/api/wearables/connections").set(auth(patient.token))).body.data;
        const response = await request(app).delete(`/api/wearables/connections/${connection._id}`).set(auth(patient.token)).expect(200);
        assert.equal(response.body.data.providerRevoked, true);
        assert.deepEqual(fake.state.deauthenticated, ["new-id"]);

        await connectTerra(patient, "another");
        await terraPost({ type: "deauth", status: "success", user: { user_id: "another" } }).expect(200);
        await drainQueue();
        assert.equal((await WearableConnection.findOne({})).status, "REVOKED");
    });

    it("refuses the callback from a different browser and on failure", async () => {
        const patient = await createPatient();
        await startConnect(patient, "terra");
        const session = fake.state.widgetSessions.at(-1);
        const successUrl = new URL(session.auth_success_redirect_url);

        const response = await request(app).get(`${successUrl.pathname}${successUrl.search}`);
        assert.equal(redirectParams(response).get("error"), "invalid_state");

        const second = await startConnect(patient, "terra");
        const failureUrl = new URL(fake.state.widgetSessions.at(-1).auth_failure_redirect_url);
        const failed = await request(app).get(`${failureUrl.pathname}${failureUrl.search}`).set("Cookie", second.cookie);
        assert.equal(redirectParams(failed).get("error"), "denied");
    });
});

describe("Acting for a dependant", () => {
    it("links the account to the family member the guardian acts for", async () => {
        const guardian = await createPatient();
        const dependant = await request(app)
            .post("/api/caregivers/dependants")
            .set(auth(guardian.token))
            .send({ name: "Lakshmi Reddy", relationship: "Mother", gender: "FEMALE" })
            .expect(201);
        const as = { ...auth(guardian.token), "X-Acting-For": dependant.body.data._id };

        const started = await request(app).post("/api/wearables/withings/connect").set(as).expect(200);
        await request(app)
            .get(`/api/wearables/withings/callback?state=${encodeURIComponent(stateFrom(started.body.data.url))}&code=${fake.authorise("3131")}`)
            .set("Cookie", cookieFrom(started))
            .expect(302);
        await drainQueue();

        const connection = await WearableConnection.findOne({});
        assert.equal(String(connection.patientId), dependant.body.data._id);
        assert.equal((await request(app).get("/api/wearables/connections").set(as)).body.data.length, 1);
        assert.equal((await request(app).get("/api/wearables/connections").set(auth(guardian.token))).body.data.length, 0);
    });
});

describe("Wearables and data rights", () => {
    it("exports connections without tokens and erases them", async () => {
        const patient = await createPatient();
        await connectWithings(patient, "901");
        await connectTerra(patient, "terra-901");

        const exported = await request(app).get("/api/privacy/export").set(auth(patient.token)).expect(200);
        assert.equal(exported.body.data.wearableConnections.length, 2);
        assert.deepEqual(exported.body.data.wearableConnections.map((c) => c.provider).sort(), ["terra", "withings"]);
        assert.doesNotMatch(JSON.stringify(exported.body.data.wearableConnections), /withings-access|withings-refresh|enc:|reference/);

        const summary = await eraseAccount(patient.userId);
        assert.equal(summary.wearableConnectionsDeleted, 2);
        assert.equal(await WearableConnection.countDocuments({}), 0);
        assert.deepEqual(fake.state.deauthenticated, ["terra-901"]);
    });
});

describe("Provider mapping", () => {
    it("decodes Withings measure groups with unit exponents", () => {
        const readings = withings.mapMeasureGroups([
            { grpid: 5, date: 1764048600, category: 1, measures: [{ value: 7046, type: 1, unit: -2 }, { value: 72, type: 11, unit: 0 }] },
            { grpid: 6, date: 1764048600, category: 1, measures: [{ value: 3712, type: 71, unit: -2 }, { value: 3650, type: 12, unit: -2 }] },
            { grpid: 7, date: 1764048600, category: 2, measures: [{ value: 6000, type: 1, unit: -2 }] },
        ]);
        assert.deepEqual(readings.map((r) => [r.type, r.value, r.source.kind, r.externalId]), [
            ["HEART_RATE", 72, "CLINICAL_DEVICE", "withings:5:HR"],
            ["WEIGHT", 70.5, "CLINICAL_DEVICE", "withings:5:WEIGHT"],
            ["TEMPERATURE", 37.1, "CLINICAL_DEVICE", "withings:6:TEMP"],
        ]);
    });

    it("keeps Withings steps for completed days only", () => {
        const now = new Date("2026-11-25T10:00:00Z");
        const readings = withings.mapActivities(
            [
                { date: "2026-11-24", steps: 9000, timezone: "Asia/Kolkata" },
                { date: "2026-11-25", steps: 1200, timezone: "Asia/Kolkata" },
            ],
            now
        );
        assert.deepEqual(readings.map((r) => [r.value, r.measuredAt]), [[9000, "2026-11-24T06:30:00.000Z"]]);
        assert.deepEqual(withings.mapSleepSummaries([{ id: 3, enddate: 1764048600, data: { total_sleep_time: 27000 } }]).map((r) => r.value), [450]);
    });

    it("thins Terra heart rate per minute and parses its notification shape", () => {
        const at = (s) => new Date(Date.UTC(2026, 10, 25, 4, 0, s)).toISOString();
        const readings = terra.mapBody({ heart_data: { heart_rate_data: { detailed: { hr_samples: [{ timestamp: at(1), bpm: 70 }, { timestamp: at(2), bpm: 41 }, { timestamp: at(61), bpm: 90 }] } } } }, "u", "POLAR");
        assert.deepEqual(readings.map((r) => r.value), [41, 90]);
        assert.deepEqual(withings.parseNotification("userid=12&appli=46&action=delete"), { providerUserId: "12", appli: 46, action: "delete" });
        assert.equal(withings.parseNotification("userid=abc"), null);
    });
});
