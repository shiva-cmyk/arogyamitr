const { describe, it, before, after, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Emergency = require("../src/modules/emergencies/emergency.model");
const Notification = require("../src/modules/notifications/notification.model");
const { runEmergencyEscalationSweep } = require("../src/jobs/emergencyEscalation");
const { clearOutbox, getOutbox } = require("../src/services/sms");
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
    kmEastOf,
} = require("./helpers/factory");
const { waitForSms, settle } = require("./helpers/sms");

const CONTACT_PHONE = "9876500000";

before(connectTestDatabase);
beforeEach(async () => {
    await clearTestDatabase();
    clearOutbox();
    delete process.env.EMERGENCY_OFFER_TIMEOUT_SECONDS;
});
afterEach(settle);
after(closeTestDatabase);

const createContactPatient = () =>
    createPatient({
        emergencyContact: { name: "Ravi", relationship: "Brother", phone: CONTACT_PHONE },
    });

const raiseSos = async (patient, emergencyType = "MEDICAL") => {
    const response = await request(app)
        .post("/api/emergencies")
        .set(auth(patient.token))
        .send({
            patientLocation: { type: "Point", coordinates: CITY_CENTRE },
            emergencyType,
        });

    assert.equal(response.status, 201);
    return response.body.data;
};

const respond = (hospital, emergencyId, action) =>
    request(app)
        .put(`/api/emergencies/${emergencyId}/respond`)
        .set(auth(hospital.token))
        .send({ action });

const inbox = (hospital) =>
    request(app)
        .get("/api/emergencies/hospital/inbox")
        .set(auth(hospital.token));

const setCapacity = (hospital, body) =>
    request(app)
        .put("/api/hospitals/capacity")
        .set(auth(hospital.token))
        .send(body);

// A moment after the current offer for `emergencyId` lapses.
const afterExpiry = async (emergencyId, extraMs = 1000) => {
    const emergency = await Emergency.findById(emergencyId);
    return new Date(emergency.offerExpiresAt.getTime() + extraMs);
};

const hospitalAt = (km, profile = {}) =>
    createHospital({ coordinates: kmEastOf(CITY_CENTRE, km), ...profile });

describe("Offer timeout escalation", () => {
    it("stamps each offer and gives the hospital the configured time to answer", async () => {
        process.env.EMERGENCY_OFFER_TIMEOUT_SECONDS = "15";
        const hospital = await hospitalAt(1);
        const patient = await createPatient();

        const sos = await raiseSos(patient);

        assert.ok(sos.offeredAt);
        assert.equal(
            new Date(sos.offerExpiresAt) - new Date(sos.offeredAt),
            15000
        );

        const box = (await inbox(hospital)).body.data;
        assert.equal(box.incoming[0].offerExpiresAt, sos.offerExpiresAt);
        assert.equal(box.offerTimeoutSeconds, 15);
        assert.ok(box.serverTime);
    });

    it("moves an unanswered SOS to the next nearest hospital and records the timeout", async () => {
        const first = await hospitalAt(1);
        const second = await hospitalAt(3);
        const patient = await createPatient();
        const sos = await raiseSos(patient);

        assert.equal(sos.hospitalId, first.profile._id);

        // Not yet due: nothing happens.
        const early = await runEmergencyEscalationSweep(new Date());
        assert.equal(early.timedOut, 0);

        const result = await runEmergencyEscalationSweep(await afterExpiry(sos._id));
        assert.equal(result.timedOut, 1);

        const stored = await Emergency.findById(sos._id);
        assert.equal(stored.status, "REQUESTED");
        assert.equal(String(stored.hospitalId), second.profile._id);
        assert.deepEqual(stored.timedOutHospitalIds.map(String), [first.profile._id]);
        // A timeout is not a rejection.
        assert.equal(stored.rejectedHospitalIds.length, 0);
        assert.equal(stored.offers.length, 1);
        assert.equal(String(stored.offers[0].hospitalId), first.profile._id);
        assert.equal(stored.offers[0].outcome, "TIMED_OUT");
        assert.equal(stored.routingStatus, "AWAITING_HOSPITAL");

        assert.equal((await inbox(first)).body.data.incoming.length, 0);
        assert.equal((await inbox(second)).body.data.incoming.length, 1);

        // The first hospital's late answer is refused with a clear reason.
        const late = await respond(first, sos._id, "ACCEPT");
        assert.equal(late.status, 409);
        assert.match(late.body.message, /passed to another hospital/);
    });

    it("lets a hospital accept after the deadline if the sweep hasn't moved it yet", async () => {
        const first = await hospitalAt(1);
        await hospitalAt(3);
        const patient = await createPatient();
        const sos = await raiseSos(patient);
        const due = await afterExpiry(sos._id);

        const accepted = await respond(first, sos._id, "ACCEPT");
        assert.equal(accepted.status, 200);

        const result = await runEmergencyEscalationSweep(due);
        assert.equal(result.timedOut, 0);

        const stored = await Emergency.findById(sos._id);
        assert.equal(stored.status, "HOSPITAL_ACCEPTED");
        assert.equal(String(stored.hospitalId), first.profile._id);
        assert.equal(stored.offers.at(-1).outcome, "ACCEPTED");
    });

    it("is idempotent and safe when several sweeps run at once", async () => {
        await hospitalAt(1);
        const second = await hospitalAt(3);
        await hospitalAt(5);
        const patient = await createPatient();
        const sos = await raiseSos(patient);
        const due = await afterExpiry(sos._id);

        // Two server instances sweeping the same moment.
        const results = await Promise.all([
            runEmergencyEscalationSweep(due),
            runEmergencyEscalationSweep(due),
            runEmergencyEscalationSweep(due),
        ]);

        assert.equal(results.reduce((sum, r) => sum + r.timedOut, 0), 1);

        // Running again at the same time changes nothing.
        assert.equal((await runEmergencyEscalationSweep(due)).timedOut, 0);

        const stored = await Emergency.findById(sos._id);
        assert.equal(String(stored.hospitalId), second.profile._id);
        assert.equal(stored.offers.length, 1);
        assert.equal(stored.timedOutHospitalIds.length, 1);

        // The second hospital was alerted exactly once.
        const alerts = await Notification.countDocuments({
            type: "EMERGENCY_INCOMING",
            "data.emergencyId": stored._id,
        });
        assert.equal(alerts, 2); // first offer + one escalation
    });

    it("widens the radius in steps and only after nearer hospitals are exhausted", async () => {
        const near = await hospitalAt(5);
        const middle = await hospitalAt(20);
        const far = await hospitalAt(40);
        const patient = await createPatient();
        const sos = await raiseSos(patient);

        let stored = await Emergency.findById(sos._id);
        assert.equal(String(stored.hospitalId), near.profile._id);
        assert.equal(stored.searchRadiusKm, 10);

        await runEmergencyEscalationSweep(await afterExpiry(sos._id));
        stored = await Emergency.findById(sos._id);
        assert.equal(String(stored.hospitalId), middle.profile._id);
        assert.equal(stored.searchRadiusKm, 25);

        await runEmergencyEscalationSweep(await afterExpiry(sos._id));
        stored = await Emergency.findById(sos._id);
        assert.equal(String(stored.hospitalId), far.profile._id);
        assert.equal(stored.searchRadiusKm, 50);
    });

    it("keeps the SOS open, tells the patient and texts the contact once when every hospital is exhausted", async () => {
        const only = await hospitalAt(2);
        const patient = await createContactPatient();
        const sos = await raiseSos(patient);
        const due = await afterExpiry(sos._id);

        await runEmergencyEscalationSweep(due);

        const stored = await Emergency.findById(sos._id);
        assert.equal(stored.status, "REQUESTED");
        assert.equal(stored.routingStatus, "NO_HOSPITAL_AVAILABLE");
        assert.equal(stored.hospitalId, null);
        assert.ok(stored.noHospitalSmsSentAt);
        assert.equal((await inbox(only)).body.data.incoming.length, 0);

        const notice = await Notification.findOne({ type: "EMERGENCY_NO_HOSPITAL" });
        assert.ok(notice, "patient is told to call 108/112");
        assert.equal(notice.priority, "CRITICAL");

        const [sms] = await waitForSms((m) => /108 or 112/.test(m.message));
        assert.equal(sms.to, `91${CONTACT_PHONE}`);
        assert.match(sms.message, /maps\.google\.com/);

        // Later re-checks find nothing new and don't text again.
        await runEmergencyEscalationSweep(new Date(due.getTime() + 5 * 60000));
        await settle();
        assert.equal(getOutbox().filter((m) => /108 or 112/.test(m.message)).length, 1);
        assert.equal(
            (await Emergency.findById(sos._id)).routingStatus,
            "NO_HOSPITAL_AVAILABLE"
        );
    });

    it("re-offers an SOS with no hospital once one becomes available", async () => {
        const patient = await createPatient();
        const sos = await raiseSos(patient);
        assert.equal(sos.routingStatus, "NO_HOSPITAL_AVAILABLE");

        const hospital = await hospitalAt(2);

        // Re-scans are throttled to once a minute.
        assert.equal((await runEmergencyEscalationSweep(new Date())).rescanned, 0);

        const result = await runEmergencyEscalationSweep(
            new Date(Date.now() + 61000)
        );
        assert.equal(result.rescanned, 1);

        const stored = await Emergency.findById(sos._id);
        assert.equal(stored.routingStatus, "AWAITING_HOSPITAL");
        assert.equal(String(stored.hospitalId), hospital.profile._id);
    });

    it("routes an SOS that was saved but never routed", async () => {
        await hospitalAt(2);
        const patient = await createPatient();
        const emergency = await Emergency.create({
            patientId: patient.profile._id,
            patientLocation: { type: "Point", coordinates: CITY_CENTRE },
        });

        assert.equal(emergency.routingStatus, "UNROUTED");

        const result = await runEmergencyEscalationSweep(
            new Date(Date.now() + 15000)
        );
        assert.equal(result.unrouted, 1);
        assert.equal(
            (await Emergency.findById(emergency._id)).routingStatus,
            "AWAITING_HOSPITAL"
        );
    });

    it("ignores accepted and cancelled emergencies", async () => {
        const hospital = await hospitalAt(1);
        await hospitalAt(3);
        const patient = await createPatient();
        const accepted = await raiseSos(patient);
        await respond(hospital, accepted._id, "ACCEPT");
        const cancelled = await raiseSos(patient);
        await request(app)
            .put(`/api/emergencies/${cancelled._id}/cancel`)
            .set(auth(patient.token))
            .send({});

        const result = await runEmergencyEscalationSweep(
            new Date(Date.now() + 10 * 60000)
        );

        assert.deepEqual(result, { timedOut: 0, unrouted: 0, rescanned: 0 });
    });
});

describe("Hospital capacity", () => {
    it("lets a hospital update its live capacity", async () => {
        const hospital = await hospitalAt(1);

        const response = await setCapacity(hospital, {
            erBedsAvailable: 4,
            icuBedsAvailable: 1,
        });

        assert.equal(response.status, 200);
        assert.equal(response.body.data.erBedsAvailable, 4);
        assert.equal(response.body.data.icuBedsAvailable, 1);
        assert.equal(response.body.data.acceptingEmergencies, true);
        assert.ok(response.body.data.updatedAt);

        const profile = await request(app)
            .get("/api/hospitals/profile")
            .set(auth(hospital.token));
        assert.equal(profile.body.data.emergencyCapacity.erBedsAvailable, 4);
    });

    it("validates capacity input and is hospital-only", async () => {
        const hospital = await hospitalAt(1);
        const patient = await createPatient();

        for (const body of [
            {},
            { erBedsAvailable: -1 },
            { icuBedsAvailable: 2.5 },
            { icuBedsAvailable: "3" },
            { acceptingEmergencies: "no" },
        ]) {
            const response = await setCapacity(hospital, body);
            assert.equal(response.status, 400, JSON.stringify(body));
        }

        assert.equal((await setCapacity(patient, { erBedsAvailable: 1 })).status, 403);
    });

    it("skips hospitals that are not accepting emergencies", async () => {
        const full = await hospitalAt(1);
        const open = await hospitalAt(3);
        await setCapacity(full, { acceptingEmergencies: false });
        const patient = await createPatient();

        const sos = await raiseSos(patient);

        assert.equal(sos.hospitalId, open.profile._id);
    });

    it("passes a waiting SOS on at once when the hospital stops accepting", async () => {
        const first = await hospitalAt(1);
        const second = await hospitalAt(3);
        const patient = await createPatient();
        const sos = await raiseSos(patient);
        assert.equal(sos.hospitalId, first.profile._id);

        await setCapacity(first, { acceptingEmergencies: false }).expect(200);

        const stored = await Emergency.findById(sos._id);
        assert.equal(String(stored.hospitalId), second.profile._id);
        assert.equal(stored.offers[0].outcome, "WITHDRAWN");
        // Not held against it: it can be offered SOS again once it reopens.
        assert.equal(stored.rejectedHospitalIds.length, 0);
        assert.equal(stored.timedOutHospitalIds.length, 0);
    });

    it("prefers the nearest hospital with a free ICU bed for cardiac, breathing and unconscious cases", async () => {
        const nearNoIcu = await hospitalAt(1);
        const icu = await hospitalAt(4);
        await setCapacity(nearNoIcu, { icuBedsAvailable: 0 });
        await setCapacity(icu, { icuBedsAvailable: 2 });
        const patient = await createPatient();

        for (const type of ["CARDIAC", "BREATHING", "UNCONSCIOUS"]) {
            const sos = await raiseSos(patient, type);
            assert.equal(sos.hospitalId, icu.profile._id, type);
        }

        // Other emergencies simply go to the nearest.
        const fall = await raiseSos(patient, "ACCIDENT");
        assert.equal(fall.hospitalId, nearNoIcu.profile._id);
    });

    it("never jumps to a farther radius step for an ICU bed", async () => {
        const near = await hospitalAt(2);
        const farIcu = await hospitalAt(15);
        await setCapacity(farIcu, { icuBedsAvailable: 5 });
        const patient = await createPatient();

        const sos = await raiseSos(patient, "CARDIAC");

        assert.equal(sos.hospitalId, near.profile._id);
    });
});
