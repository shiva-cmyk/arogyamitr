const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");

const app = require("../src/app");
const Doctor = require("../src/modules/doctors/doctor.model");
const Hospital = require("../src/modules/hospitals/hospital.model");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const {
    auth,
    unique,
    registerAndLogin,
    createPatient,
    createHospital,
} = require("./helpers/factory");

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

describe("Profile mass-assignment protection", () => {
    it("ignores a userId supplied in the patient profile body", async () => {
        const victim = await registerAndLogin("PATIENT");
        const attacker = await registerAndLogin("PATIENT");

        const response = await request(app)
            .post("/api/patients/profile")
            .set(auth(attacker.token))
            .send({ userId: victim.userId, bloodGroup: "A+" });

        assert.equal(response.status, 201);
        assert.equal(response.body.data.userId, attacker.userId);
    });

    it("does not let a patient move their profile to another user", async () => {
        const patient = await createPatient();
        const other = await registerAndLogin("PATIENT");

        await request(app)
            .put("/api/patients/profile")
            .set(auth(patient.token))
            .send({ userId: other.userId, weight: 70 })
            .expect(200);

        const profile = await request(app)
            .get("/api/patients/profile")
            .set(auth(patient.token));

        assert.equal(profile.body.data.userId, patient.userId);
        assert.equal(profile.body.data.weight, 70);
    });

    it("never lets a hospital mark itself verified", async () => {
        const hospital = await createHospital({
            verified: false,
            isVerified: true,
        });

        assert.equal(hospital.profile.isVerified, false);

        await request(app)
            .put("/api/hospitals/profile")
            .set(auth(hospital.token))
            .send({ isVerified: true })
            .expect(200);

        const stored = await Hospital.findById(hospital.profile._id);
        assert.equal(stored.isVerified, false);
    });

    it("never lets a doctor mark themselves verified", async () => {
        const hospital = await createHospital();
        const doctor = await registerAndLogin("DOCTOR");

        const created = await request(app)
            .post("/api/doctors/profile")
            .set(auth(doctor.token))
            .send({
                hospitalId: hospital.profile._id,
                specialization: "Cardiology",
                qualification: "MBBS, MD",
                licenseNumber: unique("LIC"),
                isVerified: true,
            });

        assert.equal(created.status, 201);
        assert.equal(created.body.data.isVerified, false);

        await request(app)
            .put("/api/doctors/profile")
            .set(auth(doctor.token))
            .send({ isVerified: true })
            .expect(200);

        const stored = await Doctor.findOne({ userId: doctor.userId });
        assert.equal(stored.isVerified, false);
    });
});

describe("Doctor profile validation", () => {
    it("rejects a create without required fields instead of crashing", async () => {
        const doctor = await registerAndLogin("DOCTOR");

        const response = await request(app)
            .post("/api/doctors/profile")
            .set(auth(doctor.token))
            .send({ specialization: "Cardiology" });

        assert.equal(response.status, 400);
        assert.ok(response.body.errors.licenseNumber);
    });

    it("rejects a hospitalId that does not exist", async () => {
        const doctor = await registerAndLogin("DOCTOR");

        const response = await request(app)
            .post("/api/doctors/profile")
            .set(auth(doctor.token))
            .send({
                hospitalId: new mongoose.Types.ObjectId().toString(),
                specialization: "Cardiology",
                qualification: "MBBS",
                licenseNumber: unique("LIC"),
            });

        assert.equal(response.status, 400);
        assert.equal(response.body.message, "Hospital not found");
    });
});

describe("Hospital location validation", () => {
    it("requires a location for emergency-enabled hospitals", async () => {
        const user = await registerAndLogin("HOSPITAL");

        const response = await request(app)
            .post("/api/hospitals/profile")
            .set(auth(user.token))
            .send({
                hospitalName: "City Hospital",
                registrationNumber: unique("REG"),
                emergencyAvailable: true,
            });

        assert.equal(response.status, 400);
        assert.ok(response.body.errors.location);
    });

    it("rejects malformed coordinates", async () => {
        const user = await registerAndLogin("HOSPITAL");

        const response = await request(app)
            .post("/api/hospitals/profile")
            .set(auth(user.token))
            .send({
                hospitalName: "City Hospital",
                registrationNumber: unique("REG"),
                location: { type: "Point", coordinates: [17.3, 200] },
            });

        assert.equal(response.status, 400);
    });
});
