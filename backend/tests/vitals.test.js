const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const { VitalAlert } = require("../src/modules/vitals/vital.model");
const Notification = require("../src/modules/notifications/notification.model");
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

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const minutesAgo = (m) => new Date(Date.now() - m * 60000).toISOString();
const watch = { kind: "WEARABLE", app: "HEALTH_CONNECT", device: "Galaxy Watch 6" };

const send = (patient, readings) =>
    request(app)
        .post("/api/vitals/batch")
        .set(auth(patient.token))
        .send({ readings });

const shareVitals = (patient, doctor) =>
    request(app)
        .post("/api/consents")
        .set(auth(patient.token))
        .send({ doctorId: doctor.profile._id, scopes: ["VITALS"] })
        .expect(201);

describe("Vitals ingestion", () => {
    it("accepts valid readings and explains rejected ones", async () => {
        const patient = await createPatient();

        const response = await send(patient, [
            { type: "HEART_RATE", value: 72, measuredAt: minutesAgo(5), source: watch },
            { type: "BLOOD_PRESSURE", systolic: 122, diastolic: 80, measuredAt: minutesAgo(5), source: { kind: "CLINICAL_DEVICE", device: "Omron" } },
            { type: "SPO2", value: 140, measuredAt: minutesAgo(5), source: watch },
            { type: "HEART_RATE", value: 70, measuredAt: minutesAgo(5), source: { kind: "MAGIC" } },
            { type: "TEMPERATURE", value: 98.6, unit: "°F", measuredAt: minutesAgo(5), source: watch },
            { type: "BLOOD_PRESSURE", systolic: 80, diastolic: 120, measuredAt: minutesAgo(5), source: watch },
        ]);

        assert.equal(response.status, 200);
        assert.equal(response.body.data.accepted, 2);
        assert.deepEqual(response.body.data.rejected.map((r) => r.index), [2, 3, 4, 5]);
        assert.match(response.body.data.rejected[2].reason, /must be °C/);
    });

    it("never stores the same synced reading twice", async () => {
        const patient = await createPatient();
        const reading = { type: "STEPS", value: 4200, measuredAt: minutesAgo(60), source: watch, externalId: "hc-steps-1" };

        await send(patient, [reading]);
        const again = await send(patient, [reading, { ...reading, externalId: "hc-steps-2" }]);

        assert.equal(again.body.data.accepted, 1);
        assert.equal(again.body.data.duplicates, 1);
    });

    it("summarizes by day, with totals for steps", async () => {
        const patient = await createPatient();
        await send(patient, [
            { type: "STEPS", value: 3000, measuredAt: minutesAgo(30), source: watch },
            { type: "STEPS", value: 2000, measuredAt: minutesAgo(20), source: watch },
            { type: "HEART_RATE", value: 60, measuredAt: minutesAgo(30), source: watch },
            { type: "HEART_RATE", value: 80, measuredAt: minutesAgo(20), source: watch },
        ]);

        const response = await request(app)
            .get("/api/vitals/summary?days=7")
            .set(auth(patient.token));

        const byType = Object.fromEntries(response.body.data.map((s) => [s.type, s]));
        const lastDay = (type) => byType[type].days[byType[type].days.length - 1];
        const stepsTotal = byType.STEPS.days.reduce((sum, d) => sum + d.total, 0);

        assert.equal(stepsTotal, 5000);
        assert.ok(lastDay("HEART_RATE").max >= lastDay("HEART_RATE").min);
        assert.equal(byType.HEART_RATE.latest.value, 80);
    });
});

describe("Vital alerts", () => {
    it("raises a critical alert from defaults and tells the care team", async () => {
        const patient = await createPatient();
        const doctor = await createDoctor(await createHospital());
        await shareVitals(patient, doctor);

        const response = await send(patient, [
            { type: "SPO2", value: 95, measuredAt: minutesAgo(10), source: watch },
            { type: "SPO2", value: 86, measuredAt: minutesAgo(2), source: watch },
        ]);

        assert.equal(response.body.data.alerts.length, 1);
        assert.equal(response.body.data.alerts[0].severity, "CRITICAL");

        const patientNote = await Notification.findOne({ userId: patient.userId, type: "VITAL_ALERT" });
        assert.equal(patientNote.priority, "CRITICAL");
        assert.deepEqual(patientNote.data.call, ["108", "112"]);

        const doctorNote = await Notification.findOne({ userId: doctor.userId, type: "PATIENT_VITAL_ALERT" });
        assert.ok(doctorNote);
    });

    it("does not alert on backfilled old readings", async () => {
        const patient = await createPatient();

        const response = await send(patient, [
            { type: "SPO2", value: 85, measuredAt: minutesAgo(60 * 24 * 3), source: watch },
        ]);

        assert.equal(response.body.data.accepted, 1);
        assert.equal(response.body.data.alerts.length, 0);
    });

    it("does not repeat an open alert, but escalates when it gets worse", async () => {
        const patient = await createPatient();

        await send(patient, [{ type: "HEART_RATE", value: 125, measuredAt: minutesAgo(5), source: watch }]);
        const repeat = await send(patient, [{ type: "HEART_RATE", value: 128, measuredAt: minutesAgo(3), source: watch }]);
        const worse = await send(patient, [{ type: "HEART_RATE", value: 150, measuredAt: minutesAgo(1), source: watch }]);

        assert.equal(repeat.body.data.alerts.length, 0);
        assert.equal(worse.body.data.alerts[0].severity, "CRITICAL");
        assert.equal(await VitalAlert.countDocuments(), 2);
    });

    it("uses the doctor's thresholds once set (consent required)", async () => {
        const patient = await createPatient();
        const doctor = await createDoctor(await createHospital());
        const rulesPath = `/api/doctors/patients/${patient.profile._id}/vital-rules`;

        await request(app)
            .put(rulesPath)
            .set(auth(doctor.token))
            .send({ rules: [{ type: "BLOOD_PRESSURE", max: 130, diastolicMax: 85 }] })
            .expect(403);

        await shareVitals(patient, doctor);

        const set = await request(app)
            .put(rulesPath)
            .set(auth(doctor.token))
            .send({ rules: [{ type: "BLOOD_PRESSURE", max: 130, diastolicMax: 85, severity: "WARNING" }] });

        assert.equal(set.status, 200);
        assert.equal(set.body.data.find((r) => r.type === "BLOOD_PRESSURE").source, "DOCTOR");

        // 134/82 is fine by default rules but above this doctor's limit.
        const response = await send(patient, [
            { type: "BLOOD_PRESSURE", systolic: 134, diastolic: 82, measuredAt: minutesAgo(1), source: { kind: "CLINICAL_DEVICE" } },
        ]);

        assert.equal(response.body.data.alerts.length, 1);
        assert.equal((await VitalAlert.findOne()).ruleSource, "DOCTOR");
    });

    it("gives doctors a worklist they can acknowledge", async () => {
        const patient = await createPatient();
        const doctor = await createDoctor(await createHospital());
        const stranger = await createDoctor(await createHospital());
        await shareVitals(patient, doctor);
        await send(patient, [{ type: "TEMPERATURE", value: 39.8, measuredAt: minutesAgo(1), source: watch }]);

        const worklist = await request(app)
            .get("/api/doctors/vital-alerts")
            .set(auth(doctor.token));

        assert.equal(worklist.body.data.length, 1);
        assert.equal(worklist.body.data[0].patientId.userId.name, "PATIENT User");

        const strangerList = await request(app)
            .get("/api/doctors/vital-alerts")
            .set(auth(stranger.token));
        assert.equal(strangerList.body.data.length, 0);

        const alertId = worklist.body.data[0]._id;

        await request(app)
            .put(`/api/doctors/vital-alerts/${alertId}/acknowledge`)
            .set(auth(stranger.token))
            .send({ note: "x" })
            .expect(404);

        const ack = await request(app)
            .put(`/api/doctors/vital-alerts/${alertId}/acknowledge`)
            .set(auth(doctor.token))
            .send({ note: "Called patient; paracetamol and fluids, recheck in 4h." });

        assert.equal(ack.status, 200);
        assert.equal(ack.body.data.status, "ACKNOWLEDGED");
        assert.ok(await Notification.findOne({ userId: patient.userId, type: "VITAL_ALERT_REVIEWED" }));
    });

    it("lets a consented doctor read the patient's vitals, and logs it", async () => {
        const patient = await createPatient();
        const doctor = await createDoctor(await createHospital());
        await send(patient, [{ type: "HEART_RATE", value: 70, measuredAt: minutesAgo(1), source: watch }]);

        const path = `/api/doctors/patients/${patient.profile._id}/vitals/summary`;
        await request(app).get(path).set(auth(doctor.token)).expect(403);

        await shareVitals(patient, doctor);
        const ok = await request(app).get(path).set(auth(doctor.token));
        assert.equal(ok.status, 200);

        const log = await request(app)
            .get("/api/consents/access-log")
            .set(auth(patient.token));
        assert.ok(log.body.data.some((entry) => entry.action === "VIEW_VITALS"));
    });
});
