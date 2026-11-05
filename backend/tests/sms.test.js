const { describe, it, before, after, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const request = require("supertest");

const app = require("../src/app");
const {
    sendSms,
    normalizePhone,
    getOutbox,
    clearOutbox,
} = require("../src/services/sms");
const { estimateEta, etaMinutesFor, haversineKm } = require("../src/utils/geo");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const {
    CITY_CENTRE,
    auth,
    createPatient,
    createHospital,
    createAmbulance,
    kmEastOf,
} = require("./helpers/factory");
const { waitForSms, settle } = require("./helpers/sms");

const SMS_ENV = [
    "SMS_PROVIDER",
    "MSG91_AUTH_KEY",
    "MSG91_TEMPLATE_ID",
    "TWILIO_ACCOUNT_SID",
    "TWILIO_AUTH_TOKEN",
    "TWILIO_FROM",
    "TWILIO_MESSAGING_SERVICE_SID",
];

const realPost = axios.post;

// Captures console output so tests can check nothing secret is logged.
const captureLogs = () => {
    const lines = [];
    const originals = {};

    for (const level of ["log", "warn", "error"]) {
        originals[level] = console[level];
        console[level] = (...args) => lines.push(args.join(" "));
    }

    return {
        lines,
        restore: () => Object.assign(console, originals),
    };
};

beforeEach(() => {
    clearOutbox();
    SMS_ENV.forEach((key) => delete process.env[key]);
    axios.post = realPost;
});

afterEach(() => {
    axios.post = realPost;
    SMS_ENV.forEach((key) => delete process.env[key]);
});

describe("SMS adapter", () => {
    it("normalises Indian mobile numbers", () => {
        assert.equal(normalizePhone("9876543210"), "919876543210");
        assert.equal(normalizePhone("+91 98765 43210"), "919876543210");
        assert.equal(normalizePhone("09876543210"), "919876543210");
        assert.equal(normalizePhone("12345"), null);
        assert.equal(normalizePhone(undefined), null);
    });

    it("uses the console provider by default and keeps an outbox", async () => {
        const logs = captureLogs();
        const result = await sendSms("9876543210", "Hello");
        logs.restore();

        assert.deepEqual(
            { ok: result.ok, provider: result.provider },
            { ok: true, provider: "console" }
        );
        assert.equal(getOutbox().length, 1);
        assert.equal(getOutbox()[0].to, "919876543210");
        assert.equal(getOutbox()[0].message, "Hello");
        // The full number is masked in logs.
        assert.ok(!logs.lines.join("\n").includes("9876543210"));
    });

    it("never throws for bad input or an unknown provider", async () => {
        const logs = captureLogs();
        const badPhone = await sendSms("12", "Hello");
        process.env.SMS_PROVIDER = "carrier-pigeon";
        const unknown = await sendSms("9876543210", "Hello");
        logs.restore();

        assert.equal(badPhone.ok, false);
        assert.equal(badPhone.error, "INVALID_PHONE");
        assert.equal(unknown.ok, false);
        assert.equal(unknown.error, "UNKNOWN_PROVIDER");
    });

    it("reports missing provider credentials without throwing", async () => {
        process.env.SMS_PROVIDER = "twilio";
        let called = false;
        axios.post = async () => {
            called = true;
        };

        const logs = captureLogs();
        const result = await sendSms("9876543210", "Hello");
        logs.restore();

        assert.equal(result.ok, false);
        assert.equal(called, false);
        assert.match(result.error, /TWILIO_ACCOUNT_SID/);
    });

    it("sends through Twilio with basic auth and a form body", async () => {
        Object.assign(process.env, {
            SMS_PROVIDER: "twilio",
            TWILIO_ACCOUNT_SID: "AC123",
            TWILIO_AUTH_TOKEN: "super-secret-token",
            TWILIO_FROM: "+15550001111",
        });
        const calls = [];
        axios.post = async (url, body, config) => {
            calls.push({ url, body, config });
            return { data: { sid: "SM1" } };
        };

        const result = await sendSms("9876543210", "Ambulance on the way");

        assert.deepEqual(result, { ok: true, provider: "twilio", id: "SM1" });
        assert.equal(calls[0].url, "https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json");
        assert.deepEqual(calls[0].config.auth, { username: "AC123", password: "super-secret-token" });
        const form = new URLSearchParams(calls[0].body);
        assert.equal(form.get("To"), "+919876543210");
        assert.equal(form.get("From"), "+15550001111");
        assert.equal(form.get("Body"), "Ambulance on the way");
        // Only console keeps message text in memory.
        assert.equal(getOutbox()[0].message, undefined);
    });

    it("sends through MSG91 with the auth key header", async () => {
        Object.assign(process.env, {
            SMS_PROVIDER: "msg91",
            MSG91_AUTH_KEY: "msg91-secret",
            MSG91_TEMPLATE_ID: "tmpl-1",
        });
        const calls = [];
        axios.post = async (url, body, config) => {
            calls.push({ url, body, config });
            return { data: { type: "success", request_id: "req-9" } };
        };

        const result = await sendSms("9876543210", "SOS raised");

        assert.deepEqual(result, { ok: true, provider: "msg91", id: "req-9" });
        assert.equal(calls[0].url, "https://control.msg91.com/api/v5/flow/");
        assert.equal(calls[0].config.headers.authkey, "msg91-secret");
        assert.deepEqual(calls[0].body.recipients, [
            { mobiles: "919876543210", message: "SOS raised" },
        ]);
        assert.equal(calls[0].body.template_id, "tmpl-1");
    });

    it("swallows provider failures and never logs credentials", async () => {
        Object.assign(process.env, {
            SMS_PROVIDER: "twilio",
            TWILIO_ACCOUNT_SID: "AC123",
            TWILIO_AUTH_TOKEN: "super-secret-token",
            TWILIO_FROM: "+15550001111",
        });
        axios.post = async (url, body, config) => {
            const error = new Error("Request failed with status code 401");
            error.config = config; // axios errors carry the credentials
            error.response = { status: 401, data: { message: "Authenticate" } };
            throw error;
        };

        const logs = captureLogs();
        const result = await sendSms("9876543210", "Hello");
        logs.restore();

        assert.equal(result.ok, false);
        assert.match(result.error, /401/);
        const output = logs.lines.join("\n");
        assert.ok(output.includes("failed"));
        assert.ok(!output.includes("super-secret-token"));
        assert.ok(!output.includes("9876543210"));
    });
});

describe("ETA estimates", () => {
    it("assumes 30 km/h and never shows less than a minute", () => {
        assert.equal(etaMinutesFor(15), 30);
        assert.equal(etaMinutesFor(0.05), 1);
        assert.equal(etaMinutesFor(null), null);
        assert.ok(Math.abs(haversineKm(CITY_CENTRE, kmEastOf(CITY_CENTRE, 10)) - 10) < 0.1);
    });

    it("heads to the patient before pick-up and the hospital after", () => {
        const base = {
            ambulanceLocation: { coordinates: CITY_CENTRE },
            patientLocation: { coordinates: kmEastOf(CITY_CENTRE, 2.2) },
            hospitalLocation: { coordinates: kmEastOf(CITY_CENTRE, 7.2) },
        };

        assert.deepEqual(
            estimateEta({ ...base, status: "AMBULANCE_DISPATCHED" }),
            { etaMinutes: 5, etaTarget: "PATIENT", distanceKm: 2.2 }
        );
        assert.equal(estimateEta({ ...base, status: "PATIENT_PICKED_UP" }).etaTarget, "HOSPITAL");
        assert.equal(estimateEta({ ...base, status: "COMPLETED" }).etaMinutes, null);
        // No real GPS fix yet.
        assert.equal(
            estimateEta({ ...base, status: "ARRIVING", ambulanceLocation: { coordinates: [0, 0] } }).etaMinutes,
            null
        );
    });
});

describe("Emergency contact SMS through the SOS flow", () => {
    before(connectTestDatabase);
    beforeEach(clearTestDatabase);
    afterEach(settle);
    after(closeTestDatabase);

    it("texts the contact when the SOS is raised, accepted and the ambulance leaves", async () => {
        const hospital = await createHospital({ phone: "04012345678" });
        const patient = await createPatient({
            emergencyContact: { name: "Ravi", phone: "+91 98765 00000" },
            medicalHistory: [{ condition: "Epilepsy" }],
        });
        const sos = (
            await request(app)
                .post("/api/emergencies")
                .set(auth(patient.token))
                .send({
                    patientLocation: { type: "Point", coordinates: CITY_CENTRE },
                    emergencyType: "CARDIAC",
                    description: "Severe chest pain",
                })
        ).body.data;

        const [raised] = await waitForSms((m) => /raised an SOS/.test(m.message));
        assert.equal(raised.to, "919876500000");
        assert.match(raised.message, /PATIENT User raised an SOS at https:\/\/maps\.google\.com\/\?q=17\.38500,78\.48670/);

        await request(app)
            .put(`/api/emergencies/${sos._id}/respond`)
            .set(auth(hospital.token))
            .send({ action: "ACCEPT" })
            .expect(200);

        const [accepted] = await waitForSms((m) => /accepted/.test(m.message));
        assert.match(accepted.message, new RegExp(`${hospital.profile.hospitalName} accepted PATIENT User's SOS`));
        assert.match(accepted.message, /04012345678/);

        const ambulance = await createAmbulance(hospital);
        await request(app)
            .put(`/api/ambulances/${ambulance._id}/assign`)
            .set(auth(hospital.token))
            .send({ emergencyId: sos._id })
            .expect(200);
        await request(app)
            .put(`/api/ambulances/${ambulance._id}/dispatch`)
            .set(auth(hospital.token))
            .expect(200);

        const [dispatched] = await waitForSms((m) => /on the way/.test(m.message));
        assert.match(dispatched.message, new RegExp(`Ambulance ${ambulance.vehicleNumber} is on the way`));

        // Privacy: no medical details in any SMS.
        for (const sms of getOutbox()) {
            assert.ok(!/chest pain|cardiac|epilepsy|O\+/i.test(sms.message), sms.message);
            assert.ok(sms.message.length <= 160, sms.message);
        }
    });

    it("tells the contact to call 108/112 when no hospital is available", async () => {
        const patient = await createPatient({
            emergencyContact: { name: "Ravi", phone: "9876500000" },
        });

        await request(app)
            .post("/api/emergencies")
            .set(auth(patient.token))
            .send({ patientLocation: { type: "Point", coordinates: CITY_CENTRE } })
            .expect(201);

        const [sms] = await waitForSms((m) => /108 or 112/.test(m.message));
        assert.match(sms.message, /No hospital has taken PATIENT User's SOS yet/);
    });

    it("sends nothing when the patient has no emergency contact", async () => {
        await createHospital();
        const patient = await createPatient();

        await request(app)
            .post("/api/emergencies")
            .set(auth(patient.token))
            .send({ patientLocation: { type: "Point", coordinates: CITY_CENTRE } })
            .expect(201);

        await settle();
        assert.equal(getOutbox().length, 0);
    });

    it("includes the ETA in the patient's emergency once an ambulance is moving", async () => {
        const hospital = await createHospital();
        const patient = await createPatient();
        const sos = (
            await request(app)
                .post("/api/emergencies")
                .set(auth(patient.token))
                .send({
                    patientLocation: { type: "Point", coordinates: kmEastOf(CITY_CENTRE, 4.2) },
                })
        ).body.data;
        await request(app)
            .put(`/api/emergencies/${sos._id}/respond`)
            .set(auth(hospital.token))
            .send({ action: "ACCEPT" });

        const initial = await request(app)
            .get(`/api/emergencies/${sos._id}`)
            .set(auth(patient.token));
        assert.equal(initial.body.data.etaMinutes, null);

        const ambulance = await createAmbulance(hospital);
        await request(app)
            .put(`/api/ambulances/${ambulance._id}/assign`)
            .set(auth(hospital.token))
            .send({ emergencyId: sos._id });
        await request(app)
            .put(`/api/ambulances/${ambulance._id}/dispatch`)
            .set(auth(hospital.token));

        // Parked at the hospital, 4.2 km away: 8.4 -> 9 minutes.
        const one = await request(app)
            .get(`/api/emergencies/${sos._id}`)
            .set(auth(patient.token));
        assert.equal(one.body.data.etaMinutes, 9);
        assert.equal(one.body.data.etaTarget, "PATIENT");

        const mine = await request(app)
            .get("/api/emergencies/my")
            .set(auth(patient.token));
        assert.equal(mine.body.data[0].etaMinutes, 9);

        const box = await request(app)
            .get("/api/emergencies/hospital/inbox")
            .set(auth(hospital.token));
        assert.equal(box.body.data.active[0].etaMinutes, 9);
    });
});
