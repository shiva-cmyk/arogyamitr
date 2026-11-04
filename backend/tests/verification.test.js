const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const {
    CITY_CENTRE,
    auth,
    unique,
    registerAndLogin,
    createAdmin,
    createPatient,
    createHospital,
    createDoctor,
} = require("./helpers/factory");

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

describe("Admin verifies hospitals", () => {
    it("cannot self-register as ADMIN", async () => {
        const response = await request(app)
            .post("/api/auth/register")
            .send({
                name: "Mallory",
                email: "mallory@example.com",
                password: "Str0ngPassw0rd",
                role: "ADMIN",
            });

        assert.equal(response.status, 400);
    });

    it("lists pending hospitals and approves one", async () => {
        const admin = await createAdmin();
        const pending = await createHospital({ verified: false });

        const list = await request(app)
            .get("/api/admin/hospitals?status=PENDING")
            .set(auth(admin.token));

        assert.equal(list.status, 200);
        assert.equal(list.body.data.length, 1);

        const approved = await request(app)
            .put(`/api/admin/hospitals/${pending.profile._id}/verification`)
            .set(auth(admin.token))
            .send({ approved: true });

        assert.equal(approved.status, 200);
        assert.equal(approved.body.data.isVerified, true);
        assert.equal(approved.body.data.verificationStatus, "VERIFIED");
        assert.equal(approved.body.data.verifiedBy, admin.userId);
    });

    it("requires a reason to reject", async () => {
        const admin = await createAdmin();
        const pending = await createHospital({ verified: false });

        const response = await request(app)
            .put(`/api/admin/hospitals/${pending.profile._id}/verification`)
            .set(auth(admin.token))
            .send({ approved: false });

        assert.equal(response.status, 400);
        assert.ok(response.body.errors.note);
    });

    it("blocks non-admins from admin routes", async () => {
        const hospital = await createHospital();

        const response = await request(app)
            .get("/api/admin/hospitals")
            .set(auth(hospital.token));

        assert.equal(response.status, 403);
    });

    it("re-requires verification after the registration number changes", async () => {
        const hospital = await createHospital();

        const response = await request(app)
            .put("/api/hospitals/profile")
            .set(auth(hospital.token))
            .send({ registrationNumber: unique("NEWREG") });

        assert.equal(response.status, 200);
        assert.equal(response.body.data.isVerified, false);
        assert.equal(response.body.data.verificationStatus, "PENDING");
    });
});

describe("Hospitals verify their doctors", () => {
    it("approves a doctor who works there", async () => {
        const hospital = await createHospital();
        const doctor = await createDoctor(hospital, { verified: false });

        const list = await request(app)
            .get("/api/hospitals/doctors?status=PENDING")
            .set(auth(hospital.token));
        assert.equal(list.body.data.length, 1);

        const response = await request(app)
            .put(`/api/hospitals/doctors/${doctor.profile._id}/verification`)
            .set(auth(hospital.token))
            .send({ approved: true });

        assert.equal(response.status, 200);
        assert.equal(response.body.data.isVerified, true);
    });

    it("cannot verify a doctor at another hospital", async () => {
        const hospital = await createHospital();
        const other = await createHospital();
        const doctor = await createDoctor(other, { verified: false });

        const response = await request(app)
            .put(`/api/hospitals/doctors/${doctor.profile._id}/verification`)
            .set(auth(hospital.token))
            .send({ approved: true });

        assert.equal(response.status, 404);
    });

    it("an unverified hospital cannot verify doctors", async () => {
        const hospital = await createHospital({ verified: false });
        const doctor = await createDoctor(hospital, { verified: false });

        const response = await request(app)
            .put(`/api/hospitals/doctors/${doctor.profile._id}/verification`)
            .set(auth(hospital.token))
            .send({ approved: true });

        assert.equal(response.status, 403);
    });

    it("re-requires verification when a doctor changes licence", async () => {
        const hospital = await createHospital();
        const doctor = await createDoctor(hospital);

        const response = await request(app)
            .put("/api/doctors/profile")
            .set(auth(doctor.token))
            .send({ licenseNumber: unique("LIC") });

        assert.equal(response.status, 200);
        assert.equal(response.body.data.isVerified, false);
    });
});

describe("Verification is enforced", () => {
    it("never routes an SOS to an unverified hospital", async () => {
        await createHospital({ verified: false });
        const patient = await createPatient();

        const response = await request(app)
            .post("/api/emergencies")
            .set(auth(patient.token))
            .send({
                patientLocation: { type: "Point", coordinates: CITY_CENTRE },
            });

        assert.equal(response.status, 201);
        assert.equal(response.body.data.hospitalId, null);
        assert.equal(response.body.data.routingStatus, "NO_HOSPITAL_AVAILABLE");
    });

    it("does not allow booking an unverified doctor", async () => {
        const hospital = await createHospital();
        const doctor = await createDoctor(hospital, { verified: false });
        const patient = await createPatient();

        const response = await request(app)
            .post("/api/appointments")
            .set(auth(patient.token))
            .send({
                doctorId: doctor.profile._id,
                hospitalId: hospital.profile._id,
                appointmentDate: new Date(Date.now() + 86400000).toISOString(),
                reason: "Checkup",
            });

        assert.equal(response.status, 400);
        assert.match(response.body.message, /not yet verified/);
    });

    it("has no ADMIN registration loophole via role casing", async () => {
        const response = await request(app)
            .post("/api/auth/register")
            .send({
                name: "Mallory",
                email: "mallory2@example.com",
                password: "Str0ngPassw0rd",
                role: "admin",
            });

        assert.equal(response.status, 400);
        await registerAndLogin("PATIENT");
    });
});
