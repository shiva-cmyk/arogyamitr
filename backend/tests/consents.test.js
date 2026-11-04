const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const { AccessGrant } = require("../src/modules/consents/consent.model");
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

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const setUp = async () => {
    const hospital = await createHospital();
    const doctor = await createDoctor(hospital, {
        consultationTimings: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY",
            "FRIDAY", "SATURDAY", "SUNDAY"].map((day) => ({
            day,
            startTime: "10:00",
            endTime: "11:00",
        })),
    });
    const patient = await createPatient({
        bloodGroup: "AB+",
        allergies: ["Sulfa"],
    });

    return { hospital, doctor, patient };
};

const grant = (patient, doctor, body = {}) =>
    request(app)
        .post("/api/consents")
        .set(auth(patient.token))
        .send({
            doctorId: doctor.profile._id,
            scopes: ["PROFILE"],
            ...body,
        });

const viewRecord = (doctor, patient) =>
    request(app)
        .get(`/api/doctors/patients/${patient.profile._id}`)
        .set(auth(doctor.token));

describe("Consent-based record access", () => {
    it("denies a doctor without consent", async () => {
        const { doctor, patient } = await setUp();

        const response = await viewRecord(doctor, patient);

        assert.equal(response.status, 403);
    });

    it("shows only the granted sections and logs the access", async () => {
        const { doctor, patient } = await setUp();
        await grant(patient, doctor, { scopes: ["PROFILE"] }).expect(201);

        const response = await viewRecord(doctor, patient);

        assert.equal(response.status, 200);
        assert.equal(response.body.data.patient.bloodGroup, "AB+");
        assert.deepEqual(response.body.data.patient.allergies, ["Sulfa"]);
        assert.equal(response.body.data.prescriptions, undefined);
        assert.equal(response.body.data.reports, undefined);

        const log = await request(app)
            .get("/api/consents/access-log")
            .set(auth(patient.token));

        assert.equal(log.body.data.length, 1);
        assert.equal(log.body.data[0].action, "VIEW_RECORD");
        assert.equal(log.body.data[0].ip, undefined);
    });

    it("lists consented patients for the doctor", async () => {
        const { doctor, patient } = await setUp();
        await grant(patient, doctor);

        const response = await request(app)
            .get("/api/doctors/patients")
            .set(auth(doctor.token));

        assert.equal(response.status, 200);
        assert.equal(response.body.data.length, 1);
        assert.equal(response.body.data[0].patientId.userId.name, "PATIENT User");
    });

    it("cuts off access immediately when revoked", async () => {
        const { doctor, patient } = await setUp();
        const created = (await grant(patient, doctor)).body.data;

        await request(app)
            .put(`/api/consents/${created._id}/revoke`)
            .set(auth(patient.token))
            .expect(200);

        assert.equal((await viewRecord(doctor, patient)).status, 403);
    });

    it("cuts off access when the grant expires", async () => {
        const { doctor, patient } = await setUp();
        const created = (await grant(patient, doctor)).body.data;

        await AccessGrant.updateOne(
            { _id: created._id },
            { $set: { expiresAt: new Date(Date.now() - 1000) } }
        );

        assert.equal((await viewRecord(doctor, patient)).status, 403);

        const list = await request(app)
            .get("/api/consents")
            .set(auth(patient.token));
        assert.equal(list.body.data[0].effectiveStatus, "EXPIRED");
    });

    it("merges repeat grants to the same doctor", async () => {
        const { doctor, patient } = await setUp();
        await grant(patient, doctor, { scopes: ["PROFILE"] });
        await grant(patient, doctor, { scopes: ["PRESCRIPTIONS"] });

        const grants = await AccessGrant.find({});
        assert.equal(grants.length, 1);
        assert.deepEqual(grants[0].scopes.sort(), ["PRESCRIPTIONS", "PROFILE"]);
    });

    it("validates scopes", async () => {
        const { doctor, patient } = await setUp();

        const response = await grant(patient, doctor, { scopes: ["EVERYTHING"] });

        assert.equal(response.status, 400);
        assert.ok(response.body.errors.scopes);
    });

    it("can grant access while booking, only when opted in", async () => {
        const { hospital, doctor, patient } = await setUp();
        const date = localDateOf(new Date(Date.now() + 86400000), "Asia/Kolkata");
        const slots = (
            await request(app).get(
                `/api/doctors/${doctor.profile._id}/slots?date=${date}`
            )
        ).body.data.slots;

        const bookWith = (startAt, shareRecords) =>
            request(app)
                .post("/api/appointments")
                .set(auth(patient.token))
                .send({
                    doctorId: doctor.profile._id,
                    hospitalId: hospital.profile._id,
                    appointmentDate: startAt,
                    reason: "Chest pain review",
                    shareRecords,
                });

        await bookWith(slots[0].startAt, undefined).expect(201);
        assert.equal(await AccessGrant.countDocuments(), 0);

        await bookWith(slots[1].startAt, true).expect(201);
        const [created] = await AccessGrant.find({});
        assert.equal(created.createdVia, "APPOINTMENT");
        assert.ok(created.scopes.includes("REPORTS"));
        assert.equal((await viewRecord(doctor, patient)).status, 200);
    });
});
