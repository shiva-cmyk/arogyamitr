const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const { Vital } = require("../src/modules/vitals/vital.model");
const { resetAbdmClientForTests, stats } = require("../src/services/abdm");
const {
    normalizeAbhaNumber,
    normalizeAbhaAddress,
    normalizeHprId,
    normalizeHfrId,
    maskAbhaNumber,
} = require("../src/utils/abdmIdentifiers");
const { namesMatch, dobMatches } = require("../src/modules/abdm/abdm.service");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const { auth, registerAndLogin } = require("./helpers/factory");
const { OTP, startFakeAbdm } = require("./helpers/fakeAbdm");

const ABDM_ENV_KEYS = ["ABDM_ENV", "ABDM_CLIENT_ID", "ABDM_CLIENT_SECRET", "ABDM_BASE_URL"];

let fake;

const configure = () => {
    process.env.ABDM_ENV = "sandbox";
    process.env.ABDM_CLIENT_ID = "test-client";
    process.env.ABDM_CLIENT_SECRET = "test-secret";
    process.env.ABDM_BASE_URL = fake.url;
};

const unconfigure = () => ABDM_ENV_KEYS.forEach((key) => delete process.env[key]);

before(async () => {
    await connectTestDatabase();
    fake = await startFakeAbdm();
});
beforeEach(async () => {
    await clearTestDatabase();
    unconfigure();
    resetAbdmClientForTests();
    Object.assign(fake.state, { sessionRequests: 0, certificateRequests: 0, requests: [] });
});
after(async () => {
    unconfigure();
    await fake.close();
    await closeTestDatabase();
});

// One reading, so FHIR exports contain a Patient resource to inspect.
const addReading = (patient) =>
    Vital.create({
        patientId: patient.profile._id,
        type: "HEART_RATE",
        value: 70,
        unit: "bpm",
        measuredAt: new Date(Date.now() - 3600000),
        source: { kind: "MANUAL" },
    });

const createNamedPatient = async (name = "Asha Reddy", profile = { gender: "FEMALE", dateOfBirth: "1979-06-14" }) => {
    const user = await registerAndLogin("PATIENT", { name });
    const created = await request(app).post("/api/patients/profile").set(auth(user.token)).send(profile).expect(201);
    return { ...user, profile: created.body.data };
};

const startOtp = (patient, body) =>
    request(app)
        .post("/api/abdm/abha/otp")
        .set(auth(patient.token))
        .send({ loginHint: "abha-number", otpSystem: "aadhaar", value: "91-1111-2222-3333", ...body });

const verify = (patient, sessionId, otp = OTP) =>
    request(app).post("/api/abdm/abha/verify").set(auth(patient.token)).send({ sessionId, otp });

const confirm = (patient, sessionId, extra = {}) =>
    request(app)
        .post("/api/abdm/abha/confirm")
        .set(auth(patient.token))
        .send({ sessionId, confirm: true, ...extra });

const status = (patient) => request(app).get("/api/abdm/status").set(auth(patient.token));

const linkVia = async (patient, body) => {
    const started = await startOtp(patient, body);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const verified = await verify(patient, started.body.data.sessionId);
    assert.equal(verified.status, 200, JSON.stringify(verified.body));
    return verified.body.data;
};

describe("ABDM identifier formats", () => {
    it("accepts 14-digit ABHA numbers in any spacing and formats them", () => {
        assert.equal(normalizeAbhaNumber("91111122223333"), "91-1111-2222-3333");
        assert.equal(normalizeAbhaNumber("91 1111 2222 3333"), "91-1111-2222-3333");
        assert.equal(normalizeAbhaNumber("91-1111-2222-3333"), "91-1111-2222-3333");
        assert.equal(normalizeAbhaNumber("91-1111-2222-333"), null);
        assert.equal(normalizeAbhaNumber("91-1111-2222-333X"), null);
        assert.equal(normalizeAbhaNumber(undefined), null);
        assert.equal(maskAbhaNumber("91-1111-2222-3333"), "XX-XXXX-XXXX-3333");
    });

    it("accepts ABHA addresses on @abdm and @sbx only", () => {
        assert.equal(normalizeAbhaAddress(" Asha.Reddy@ABDM "), "asha.reddy@abdm");
        assert.equal(normalizeAbhaAddress("asha_1979@sbx"), "asha_1979@sbx");
        assert.equal(normalizeAbhaAddress("asha@gmail.com"), null);
        assert.equal(normalizeAbhaAddress(".asha@abdm"), null);
        assert.equal(normalizeAbhaAddress("as..ha@abdm"), null);
        assert.equal(normalizeAbhaAddress("ab@abdm"), null);
        assert.equal(normalizeAbhaAddress("asha@abdm@sbx"), null);
    });

    it("validates HPR and HFR ids", () => {
        assert.equal(normalizeHprId("71 1234 5678 9012"), "71-1234-5678-9012");
        assert.equal(normalizeHprId("7112345678"), null);
        assert.equal(normalizeHfrId("in2910000123"), "IN2910000123");
        assert.equal(normalizeHfrId("IN29100001"), null);
        assert.equal(normalizeHfrId("XX2910000123"), null);
    });

    it("matches names leniently and dates of birth on the parts given", () => {
        assert.equal(namesMatch("Asha Reddy", "Mrs. ASHA REDDY"), true);
        assert.equal(namesMatch("Asha Reddy", "Asha Rani Reddy"), true);
        assert.equal(namesMatch("A Reddy", "Asha Reddy"), true);
        assert.equal(namesMatch("Asha Reddy", "Ashwini Rao"), false);
        assert.equal(namesMatch("", "Asha"), null);
        const dob = new Date("1979-06-14T00:00:00Z");
        assert.equal(dobMatches(dob, { year: 1979 }), true);
        assert.equal(dobMatches(dob, { year: 1979, month: 6, day: 14 }), true);
        assert.equal(dobMatches(dob, { year: 1979, month: 6, day: 15 }), false);
        assert.equal(dobMatches(null, { year: 1979 }), null);
    });
});

describe("ABHA when ABDM is not configured", () => {
    it("reports not configured and refuses OTP linking with 503", async () => {
        const patient = await createNamedPatient();

        const current = await status(patient);
        assert.equal(current.status, 200);
        assert.equal(current.body.data.configured, false);
        assert.equal(current.body.data.abha.verified, false);

        const response = await startOtp(patient, {});
        assert.equal(response.status, 503);
        assert.equal(response.body.message, "ABDM integration not configured");
        assert.equal(fake.state.requests.length, 0);
    });

    it("stores a manual ABHA, clearly marked unverified, and never exports it", async () => {
        const patient = await createNamedPatient();

        const saved = await request(app)
            .put("/api/abdm/abha/manual")
            .set(auth(patient.token))
            .send({ number: "91 9999 8888 7777", address: "Asha@ABDM" });

        assert.equal(saved.status, 200);
        assert.deepEqual(saved.body.data, {
            number: "91-9999-8888-7777",
            address: "asha@abdm",
            verified: false,
            verifiedAt: null,
            linkedVia: "MANUAL",
        });

        const profile = await request(app).get("/api/patients/profile").set(auth(patient.token));
        assert.equal(profile.body.data.abha.verified, false);
        assert.equal(profile.body.data.abha.linkedVia, "MANUAL");

        await addReading(patient);
        const exported = await request(app).get("/api/fhir/patients/me/bundle").set(auth(patient.token));
        assert.equal(exported.status, 200);
        assert.match(exported.text, /"resourceType":"Patient"/);
        assert.doesNotMatch(exported.text, /91-9999-8888-7777/);
    });

    it("rejects malformed manual entries", async () => {
        const patient = await createNamedPatient();

        const response = await request(app)
            .put("/api/abdm/abha/manual")
            .set(auth(patient.token))
            .send({ number: "1234", address: "me@gmail.com" });

        assert.equal(response.status, 400);
        assert.ok(response.body.errors.number);
        assert.ok(response.body.errors.address);

        const empty = await request(app).put("/api/abdm/abha/manual").set(auth(patient.token)).send({});
        assert.equal(empty.status, 400);
    });

    it("cannot be used to set ABHA through the profile endpoint", async () => {
        const patient = await createNamedPatient();

        await request(app)
            .put("/api/patients/profile")
            .set(auth(patient.token))
            .send({ abha: { number: "91-1111-2222-3333", verified: true } })
            .expect(200);

        const current = await status(patient);
        assert.equal(current.body.data.abha.verified, false);
        assert.equal(current.body.data.abha.number, null);
    });

    it("is for patients only", async () => {
        const doctorUser = await registerAndLogin("DOCTOR");
        const response = await request(app).get("/api/abdm/status").set(auth(doctorUser.token));
        assert.equal(response.status, 403);
    });
});

describe("ABHA linking by OTP (fake ABDM gateway)", () => {
    beforeEach(configure);

    it("links a verified ABHA after OTP and confirmation", async () => {
        const patient = await createNamedPatient();

        const started = await startOtp(patient, {});
        assert.equal(started.status, 200);
        assert.match(started.body.data.message, /\*{6}3210/);
        assert.equal(started.body.data.txnId, undefined); // ABDM's txn id stays server-side

        // The identifier travelled encrypted with ABDM's public key.
        const otpRequest = fake.state.requests.find((r) => r.path.endsWith("/profile/login/request/otp"));
        assert.notEqual(otpRequest.body.loginId, "91-1111-2222-3333");
        assert.equal(fake.decrypt(otpRequest.body.loginId), "91-1111-2222-3333");
        assert.deepEqual(otpRequest.body.scope, ["abha-login", "aadhaar-verify"]);
        assert.equal(otpRequest.body.otpSystem, "aadhaar");
        assert.equal(otpRequest.body.loginHint, "abha-number");
        assert.equal(otpRequest.headers["x-cm-id"], "sbx");
        assert.ok(otpRequest.headers["request-id"]);
        assert.ok(otpRequest.headers.timestamp);

        const verified = await verify(patient, started.body.data.sessionId);
        assert.equal(verified.status, 200);
        const verifyRequest = fake.state.requests.find((r) => r.path.endsWith("/profile/login/verify"));
        assert.equal(fake.decrypt(verifyRequest.body.authData.otp.otpValue), OTP);
        assert.deepEqual(verified.body.data.match, { name: true, dateOfBirth: true, gender: true });
        assert.equal(verified.body.data.canLink, true);
        assert.equal(verified.body.data.abhaProfile.abhaNumber, "91-1111-2222-3333");
        assert.equal(verified.body.data.abhaProfile.dateOfBirthText, "1979-06-14");

        // Nothing is linked until the patient confirms.
        assert.equal((await status(patient)).body.data.abha.verified, false);

        const linked = await confirm(patient, started.body.data.sessionId);
        assert.equal(linked.status, 200);
        assert.equal(linked.body.data.verified, true);
        assert.equal(linked.body.data.number, "91-1111-2222-3333");
        assert.equal(linked.body.data.address, "asha.reddy@sbx");
        assert.equal(linked.body.data.linkedVia, "ABDM_OTP_AADHAAR");
        assert.ok(linked.body.data.verifiedAt);

        const current = await status(patient);
        assert.equal(current.body.data.configured, true);
        assert.equal(current.body.data.environment, "sandbox");

        // A verified ABHA becomes the Patient identifier in FHIR exports.
        await addReading(patient);
        const exported = await request(app).get("/api/fhir/patients/me/bundle").set(auth(patient.token));
        assert.match(exported.text, /"system":"https:\/\/healthid.ndhm.gov.in","value":"91-1111-2222-3333"/);

        // The session can't be replayed.
        const again = await confirm(patient, started.body.data.sessionId);
        assert.equal(again.status, 409);
    });

    it("caches the gateway session token and public key", async () => {
        const patient = await createNamedPatient();

        await startOtp(patient, {}).expect(200);
        await startOtp(patient, {}).expect(200);
        await startOtp(patient, { loginHint: "abha-address", otpSystem: "abdm", value: "asha.reddy@sbx" }).expect(200);

        assert.equal(fake.state.sessionRequests, 1);
        assert.equal(fake.state.certificateRequests, 1);
        assert.equal(stats.sessionRequests, 1);
    });

    it("gets a new session token when ABDM says the old one expired", async () => {
        const patient = await createNamedPatient();
        await startOtp(patient, {}).expect(200);

        fake.state.rejectNextWith401 = true;
        const response = await startOtp(patient, {});

        assert.equal(response.status, 200);
        assert.equal(fake.state.sessionRequests, 2);
    });

    it("refreshes a token that is about to expire", async () => {
        const shortLived = await startFakeAbdm({ expiresIn: 30 }); // inside the 60 s margin
        process.env.ABDM_BASE_URL = shortLived.url;
        try {
            const patient = await createNamedPatient();
            await startOtp(patient, {}).expect(200);
            await startOtp(patient, {}).expect(200);
            // Never reused: one for the key fetch, then a fresh one per call.
            assert.equal(shortLived.state.sessionRequests, 3);
        } finally {
            await shortLived.close();
        }
    });

    it("links by ABHA address with a mobile OTP", async () => {
        const patient = await createNamedPatient();

        const started = await startOtp(patient, { loginHint: "abha-address", otpSystem: "abdm", value: "Asha.Reddy@sbx" });
        assert.equal(started.status, 200);
        const otpRequest = fake.state.requests.find((r) => r.path.endsWith("/phr/web/login/abha/request/otp"));
        assert.deepEqual(otpRequest.body.scope, ["abha-address-login", "mobile-verify"]);
        assert.equal(fake.decrypt(otpRequest.body.loginId), "asha.reddy@sbx");

        await verify(patient, started.body.data.sessionId).expect(200);
        const linked = await confirm(patient, started.body.data.sessionId);

        assert.equal(linked.status, 200);
        assert.equal(linked.body.data.linkedVia, "ABDM_OTP_MOBILE");
        assert.equal(linked.body.data.number, "91-1111-2222-3333");
    });

    it("rejects a wrong OTP, and locks the attempt after three", async () => {
        const patient = await createNamedPatient();
        const started = await startOtp(patient, {});
        const { sessionId } = started.body.data;

        for (let i = 0; i < 3; i += 1) {
            const wrong = await verify(patient, sessionId, "000000");
            assert.equal(wrong.status, 400);
            assert.equal(wrong.body.message, "The OTP is incorrect or has expired.");
        }

        const locked = await verify(patient, sessionId, OTP);
        assert.equal(locked.status, 429);

        const malformed = await verify(patient, sessionId, "12ab");
        assert.equal(malformed.status, 400);
    });

    it("needs explicit acknowledgement when only the name differs", async () => {
        const patient = await createNamedPatient();
        const data = await linkVia(patient, { value: "91-2222-3333-4444" });

        assert.deepEqual(data.match, { name: false, dateOfBirth: true, gender: true });
        assert.equal(data.canLink, true);
        assert.equal(data.nameNeedsConfirmation, true);

        const refused = await confirm(patient, data.sessionId);
        assert.equal(refused.status, 409);
        assert.deepEqual(refused.body.errors.mismatches, ["name"]);

        const accepted = await confirm(patient, data.sessionId, { acceptNameMismatch: true });
        assert.equal(accepted.status, 200);
        assert.equal(accepted.body.data.verified, true);
    });

    it("refuses to link when date of birth or gender don't match", async () => {
        const patient = await createNamedPatient();
        const data = await linkVia(patient, { value: "91-4444-5555-6666" });

        assert.deepEqual(data.match, { name: false, dateOfBirth: false, gender: false });
        assert.equal(data.canLink, false);
        assert.deepEqual(data.blockingMismatches, ["dateOfBirth", "gender"]);

        const refused = await confirm(patient, data.sessionId, { acceptNameMismatch: true });
        assert.equal(refused.status, 409);
        assert.deepEqual(refused.body.errors.mismatches, ["dateOfBirth", "gender"]);
        assert.equal((await status(patient)).body.data.abha.verified, false);
    });

    it("requires the patient's confirmation flag", async () => {
        const patient = await createNamedPatient();
        const data = await linkVia(patient, {});

        const response = await request(app)
            .post("/api/abdm/abha/confirm")
            .set(auth(patient.token))
            .send({ sessionId: data.sessionId });

        assert.equal(response.status, 400);
    });

    it("won't link one ABHA to two accounts", async () => {
        const first = await createNamedPatient();
        const firstData = await linkVia(first, {});
        await confirm(first, firstData.sessionId).expect(200);

        const second = await createNamedPatient();
        const secondData = await linkVia(second, {});
        const response = await confirm(second, secondData.sessionId);

        assert.equal(response.status, 409);
        assert.match(response.body.message, /already linked/);
    });

    it("keeps a verified ABHA from being overwritten manually, until unlinked", async () => {
        const patient = await createNamedPatient();
        const data = await linkVia(patient, {});
        await confirm(patient, data.sessionId).expect(200);

        const manual = await request(app)
            .put("/api/abdm/abha/manual")
            .set(auth(patient.token))
            .send({ number: "91-9999-8888-7777" });
        assert.equal(manual.status, 409);

        const unlinked = await request(app).delete("/api/abdm/abha").set(auth(patient.token));
        assert.equal(unlinked.status, 200);
        assert.equal(unlinked.body.data.verified, false);
        assert.equal(unlinked.body.data.number, null);
    });

    it("explains unknown ABHAs, wrong-environment addresses and ABDM outages", async () => {
        const patient = await createNamedPatient();

        const unknown = await startOtp(patient, { value: "91-0000-0000-0000" });
        assert.equal(unknown.status, 400);
        assert.match(unknown.body.message, /could not send an OTP/);

        const production = await startOtp(patient, { loginHint: "abha-address", value: "asha.reddy@abdm" });
        assert.equal(production.status, 400);
        assert.match(production.body.errors.value, /@sbx/);

        const badInput = await startOtp(patient, { loginHint: "email", otpSystem: "sms", value: "x" });
        assert.equal(badInput.status, 400);
        assert.ok(badInput.body.errors.loginHint);
        assert.ok(badInput.body.errors.otpSystem);

        await startOtp(patient, {}).expect(200); // warm the token and key caches
        fake.state.failNextWith500 = true;
        const outage = await startOtp(patient, {});
        assert.equal(outage.status, 502);
    });

    it("reports bad gateway credentials as an ABDM outage, not a client error", async () => {
        process.env.ABDM_CLIENT_SECRET = "wrong";
        const patient = await createNamedPatient();

        const response = await startOtp(patient, {});

        // Our credentials being wrong is our problem, never the patient's.
        assert.equal(response.status, 502);
    });

    it("refuses expired or foreign sessions", async () => {
        const patient = await createNamedPatient();
        const other = await createNamedPatient();
        const started = await startOtp(patient, {});

        const foreign = await verify(other, started.body.data.sessionId);
        assert.equal(foreign.status, 410);

        const AbhaLinkSession = require("../src/modules/abdm/abhaLinkSession.model");
        await AbhaLinkSession.updateOne({ _id: started.body.data.sessionId }, { expiresAt: new Date(Date.now() - 1000) });
        const expired = await verify(patient, started.body.data.sessionId);
        assert.equal(expired.status, 410);
    });
});
