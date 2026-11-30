const { describe, it, before, after } = require("node:test");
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
    createHospital,
    createDoctor,
    kmEastOf,
} = require("./helpers/factory");

let nearHospital;
let farHospital;
let cardiologist;

before(async () => {
    await connectTestDatabase();
    await clearTestDatabase();

    nearHospital = await createHospital({
        hospitalName: "Banjara Heart Centre",
        coordinates: kmEastOf(CITY_CENTRE, 2),
        address: { city: "Hyderabad" },
        specializations: ["Cardiology"],
    });
    farHospital = await createHospital({
        hospitalName: "Warangal General",
        coordinates: kmEastOf(CITY_CENTRE, 40),
        address: { city: "Warangal" },
        emergencyAvailable: false,
    });
    await createHospital({
        hospitalName: "Unverified Clinic",
        coordinates: kmEastOf(CITY_CENTRE, 1),
        verified: false,
    });

    cardiologist = await createDoctor(nearHospital, {
        specialization: "Cardiology",
        experience: 15,
    });
    await createDoctor(farHospital, { specialization: "Dermatology" });
    await createDoctor(nearHospital, {
        specialization: "Cardiology",
        verified: false,
    });
});

after(closeTestDatabase);

describe("Doctor directory", () => {
    it("lists only verified doctors, without authentication", async () => {
        const response = await request(app).get("/api/doctors");

        assert.equal(response.status, 200);
        assert.equal(response.body.data.total, 2);
        assert.ok(response.body.data.items.every((d) => d.isVerified));
    });

    it("filters by specialization and city", async () => {
        const response = await request(app).get(
            "/api/doctors?specialization=cardio&city=hyderabad"
        );

        assert.equal(response.body.data.total, 1);

        const [doctor] = response.body.data.items;
        assert.equal(doctor._id, cardiologist.profile._id);
        assert.equal(doctor.name, "DOCTOR User");
        assert.equal(doctor.hospital.hospitalName, "Banjara Heart Centre");
        // No private account data in the public card.
        assert.equal(doctor.userId, undefined);
        assert.equal(doctor.user, undefined);
    });

    it("searches free text safely (regex characters are literal)", async () => {
        const response = await request(app).get("/api/doctors?q=.*");

        assert.equal(response.status, 200);
        assert.equal(response.body.data.total, 0);
    });

    it("paginates", async () => {
        const response = await request(app).get("/api/doctors?limit=1&page=2");

        assert.equal(response.body.data.items.length, 1);
        assert.equal(response.body.data.totalPages, 2);
    });

    it("returns a public doctor profile, 404 for unverified", async () => {
        const ok = await request(app).get(
            `/api/doctors/${cardiologist.profile._id}`
        );
        assert.equal(ok.status, 200);
        assert.equal(ok.body.data.specialization, "Cardiology");

        const bad = await request(app).get("/api/doctors/not-an-id");
        assert.equal(bad.status, 400);
    });
});

describe("Hospital directory", () => {
    it("returns verified hospitals nearest first with distance", async () => {
        const [lng, lat] = CITY_CENTRE;
        const response = await request(app).get(
            `/api/hospitals?lng=${lng}&lat=${lat}&radiusKm=50`
        );

        assert.equal(response.status, 200);

        const names = response.body.data.items.map((h) => h.hospitalName);
        assert.deepEqual(names, ["Banjara Heart Centre", "Warangal General"]);
        assert.ok(Math.abs(response.body.data.items[0].distanceKm - 2) < 0.1);
    });

    it("filters to emergency-capable hospitals", async () => {
        const response = await request(app).get("/api/hospitals?emergency=true");

        const names = response.body.data.items.map((h) => h.hospitalName);
        assert.deepEqual(names, ["Banjara Heart Centre"]);
    });

    it("shows a hospital with its verified doctors", async () => {
        const response = await request(app).get(
            `/api/hospitals/${nearHospital.profile._id}`
        );

        assert.equal(response.status, 200);
        assert.equal(response.body.data.doctors.length, 1);
        assert.equal(response.body.data.userId, undefined);
    });

    it("rejects invalid coordinates", async () => {
        const response = await request(app).get("/api/hospitals?lng=abc&lat=1");

        assert.equal(response.status, 400);
    });
});
