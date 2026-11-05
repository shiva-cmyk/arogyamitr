const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Ambulance = require("../src/modules/ambulances/ambulance.model");
const User = require("../src/modules/auth/auth.model");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const {
    PASSWORD,
    CITY_CENTRE,
    auth,
    registerAndLogin,
    createPatient,
    createHospital,
    createAmbulance,
    createDriverLogin,
    kmEastOf,
} = require("./helpers/factory");

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const driverLoginBody = (overrides = {}) => ({
    name: "Suresh Kumar",
    email: `suresh${Date.now()}@example.com`,
    phone: "9000022222",
    password: PASSWORD,
    ...overrides,
});

const assignment = (driver) =>
    request(app).get("/api/driver/assignment").set(auth(driver.token));

const driverStatus = (driver, status) =>
    request(app)
        .put("/api/driver/status")
        .set(auth(driver.token))
        .send({ status });

const driverLocation = (driver, coordinates) =>
    request(app)
        .put("/api/driver/location")
        .set(auth(driver.token))
        .send({ coordinates });

// A patient's SOS accepted by `hospital`, with `ambulance` assigned and
// (optionally) dispatched.
const setUpJob = async ({ dispatch = true } = {}) => {
    const hospital = await createHospital();
    const patient = await createPatient({
        bloodGroup: "AB-",
        allergies: ["Sulfa"],
        emergencyContact: { name: "Lakshmi", relationship: "Mother", phone: "9876511111" },
    });
    const ambulance = await createAmbulance(hospital);
    const driver = await createDriverLogin(hospital, ambulance);

    const sos = (
        await request(app)
            .post("/api/emergencies")
            .set(auth(patient.token))
            .send({
                patientLocation: { type: "Point", coordinates: kmEastOf(CITY_CENTRE, 3) },
                emergencyType: "ACCIDENT",
                description: "Bike accident",
            })
    ).body.data;

    await request(app)
        .put(`/api/emergencies/${sos._id}/respond`)
        .set(auth(hospital.token))
        .send({ action: "ACCEPT" })
        .expect(200);
    await request(app)
        .put(`/api/ambulances/${ambulance._id}/assign`)
        .set(auth(hospital.token))
        .send({ emergencyId: sos._id })
        .expect(200);

    if (dispatch) {
        await request(app)
            .put(`/api/ambulances/${ambulance._id}/dispatch`)
            .set(auth(hospital.token))
            .expect(200);
    }

    return { hospital, patient, ambulance, driver, sos };
};

describe("Driver accounts", () => {
    it("lets a hospital create a driver login for its own ambulance", async () => {
        const hospital = await createHospital();
        const ambulance = await createAmbulance(hospital);
        const body = driverLoginBody();

        const response = await request(app)
            .post(`/api/ambulances/${ambulance._id}/driver`)
            .set(auth(hospital.token))
            .send(body);

        assert.equal(response.status, 201);
        assert.equal(response.body.data.driver.role, "DRIVER");
        assert.equal(response.body.data.driver.password, undefined);
        assert.equal(response.body.data.ambulance.driverName, "Suresh Kumar");
        assert.equal(response.body.data.ambulance.driverPhone, "9000022222");

        const login = await request(app)
            .post("/api/auth/login")
            .send({ email: body.email, password: PASSWORD });
        assert.equal(login.status, 200);
        assert.equal(login.body.data.user.role, "DRIVER");
    });

    it("does not let a hospital create drivers for another hospital's ambulance", async () => {
        const owner = await createHospital();
        const other = await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 5) });
        const ambulance = await createAmbulance(owner);

        const response = await request(app)
            .post(`/api/ambulances/${ambulance._id}/driver`)
            .set(auth(other.token))
            .send(driverLoginBody());

        assert.equal(response.status, 404);
        assert.equal(await User.countDocuments({ role: "DRIVER" }), 0);
    });

    it("only hospitals can create driver logins", async () => {
        const hospital = await createHospital();
        const ambulance = await createAmbulance(hospital);

        for (const role of ["PATIENT", "DOCTOR"]) {
            const user = await registerAndLogin(role);
            const response = await request(app)
                .post(`/api/ambulances/${ambulance._id}/driver`)
                .set(auth(user.token))
                .send(driverLoginBody());

            assert.equal(response.status, 403, role);
        }
    });

    it("validates the driver login and allows one per ambulance", async () => {
        const hospital = await createHospital();
        const ambulance = await createAmbulance(hospital);
        const create = (body) =>
            request(app)
                .post(`/api/ambulances/${ambulance._id}/driver`)
                .set(auth(hospital.token))
                .send(body);

        assert.equal((await create(driverLoginBody({ password: "weak" }))).status, 400);
        assert.equal((await create(driverLoginBody({ phone: "" }))).status, 400);
        assert.equal((await create(driverLoginBody())).status, 201);
        assert.equal((await create(driverLoginBody({ email: "second@example.com" }))).status, 409);
        assert.equal(await User.countDocuments({ role: "DRIVER" }), 1);
    });

    it("never lets anyone self-register as a driver or admin", async () => {
        for (const role of ["DRIVER", "ADMIN"]) {
            const response = await request(app)
                .post("/api/auth/register")
                .send({
                    name: "Sneaky",
                    email: `sneaky-${role}@example.com`,
                    password: PASSWORD,
                    role,
                });

            assert.equal(response.status, 400, role);
            assert.ok(response.body.errors.role, role);
        }

        assert.equal(await User.countDocuments({}), 0);
    });

    it("revokes access when the hospital removes the driver login", async () => {
        const hospital = await createHospital();
        const ambulance = await createAmbulance(hospital);
        const driver = await createDriverLogin(hospital, ambulance);

        const removed = await request(app)
            .delete(`/api/ambulances/${ambulance._id}/driver`)
            .set(auth(hospital.token));

        assert.equal(removed.status, 200);
        assert.equal(removed.body.data.driverUserId, null);
        // The old token no longer reaches any ambulance...
        assert.equal((await assignment(driver)).status, 404);
        // ...and the account can't sign in again.
        const login = await request(app)
            .post("/api/auth/login")
            .send({ email: driver.email, password: PASSWORD });
        assert.equal(login.status, 403);
    });
});

describe("Driver app endpoints", () => {
    it("blocks every other role from the driver endpoints", async () => {
        const hospital = await createHospital();
        const patient = await createPatient();

        for (const user of [hospital, patient]) {
            assert.equal((await assignment(user)).status, 403);
            assert.equal((await driverStatus(user, "ARRIVING")).status, 403);
            assert.equal((await driverLocation(user, CITY_CENTRE)).status, 403);
        }

        assert.equal((await request(app).get("/api/driver/assignment")).status, 401);
    });

    it("does not let a driver use the hospital's ambulance endpoints", async () => {
        const { driver, ambulance } = await setUpJob();

        const response = await request(app)
            .put(`/api/ambulances/${ambulance._id}/status`)
            .set(auth(driver.token))
            .send({ status: "ARRIVING" });

        assert.equal(response.status, 403);
    });

    it("shows an idle driver their ambulance and no job", async () => {
        const hospital = await createHospital();
        const ambulance = await createAmbulance(hospital);
        const driver = await createDriverLogin(hospital, ambulance);

        const response = await assignment(driver);

        assert.equal(response.status, 200);
        assert.equal(response.body.data.ambulance.vehicleNumber, ambulance.vehicleNumber);
        assert.equal(response.body.data.ambulance.status, "AVAILABLE");
        assert.equal(response.body.data.ambulance.hospital.hospitalName, hospital.profile.hospitalName);
        assert.equal(response.body.data.emergency, null);
    });

    it("gives the crew what they need for the assigned emergency, and no more", async () => {
        const { hospital, driver, sos } = await setUpJob();

        const response = await assignment(driver);
        const job = response.body.data.emergency;

        assert.equal(response.status, 200);
        assert.equal(job._id, sos._id);
        assert.equal(job.status, "AMBULANCE_DISPATCHED");
        assert.equal(job.description, "Bike accident");
        assert.deepEqual(job.patientLocation.coordinates, kmEastOf(CITY_CENTRE, 3));
        assert.equal(job.patient.name, "PATIENT User");
        assert.equal(job.patient.bloodGroup, "AB-");
        assert.deepEqual(job.patient.allergies, ["Sulfa"]);
        assert.equal(job.patient.emergencyContact.phone, "9876511111");
        assert.equal(job.hospital.hospitalName, hospital.profile.hospitalName);
        assert.equal(job.etaTarget, "PATIENT");
        assert.ok(job.etaMinutes >= 1);
        // Not shared with the crew.
        assert.equal(job.patient.medicalHistory, undefined);
        assert.equal(job.patient.dateOfBirth, undefined);
    });

    it("runs the trip from the driver app and frees the ambulance", async () => {
        const { driver, ambulance, sos, patient } = await setUpJob();

        assert.equal((await driverStatus(driver, "PATIENT_PICKED_UP")).status, 400, "no skipping");
        assert.equal((await driverStatus(driver, "DISPATCHED")).status, 400, "unknown status");

        for (const status of ["ARRIVING", "PATIENT_PICKED_UP", "HOSPITAL_ARRIVED", "COMPLETED"]) {
            const response = await driverStatus(driver, status);
            assert.equal(response.status, 200, status);
            assert.equal(response.body.data.status, status);
        }

        const stored = await Ambulance.findById(ambulance._id);
        assert.equal(stored.status, "AVAILABLE");
        assert.equal(stored.assignedEmergencyId, null);

        const seen = await request(app)
            .get(`/api/emergencies/${sos._id}`)
            .set(auth(patient.token));
        assert.equal(seen.body.data.status, "COMPLETED");

        // Job finished: back to idle.
        assert.equal((await assignment(driver)).body.data.emergency, null);
    });

    it("refuses GPS before the ambulance is dispatched", async () => {
        const { driver } = await setUpJob({ dispatch: false });

        const early = await driverLocation(driver, kmEastOf(CITY_CENTRE, 1));

        assert.equal(early.status, 400);
    });

    it("updates location for an ON_TRIP ambulance and estimates arrival", async () => {
        const { driver, ambulance } = await setUpJob();
        const position = kmEastOf(CITY_CENTRE, 0.3);

        const invalid = await driverLocation(driver, [200, 100]);
        assert.equal(invalid.status, 400);

        // 2.7 km from the patient at 30 km/h: 5.4, rounded up to 6 minutes.
        const response = await driverLocation(driver, position);

        assert.equal(response.status, 200);
        assert.equal(response.body.data.etaTarget, "PATIENT");
        assert.equal(response.body.data.etaMinutes, 6);
        assert.equal(response.body.data.etaIsEstimate, true);

        const stored = await Ambulance.findById(ambulance._id);
        assert.deepEqual(stored.currentLocation.coordinates, position);

        // After pick-up the estimate is to the hospital instead.
        await driverStatus(driver, "ARRIVING");
        await driverStatus(driver, "PATIENT_PICKED_UP");
        const toHospital = await driverLocation(driver, kmEastOf(CITY_CENTRE, 2.7));
        assert.equal(toHospital.body.data.etaTarget, "HOSPITAL");
        assert.equal(toHospital.body.data.etaMinutes, 6);
    });

    it("keeps a driver to their own ambulance", async () => {
        const job = await setUpJob();
        const otherHospital = await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 6) });
        const otherAmbulance = await createAmbulance(otherHospital);
        const otherDriver = await createDriverLogin(otherHospital, otherAmbulance);

        // The other driver's ambulance is idle, so there is nothing to move:
        // job A's emergency and ambulance are out of reach.
        assert.equal((await driverStatus(otherDriver, "ARRIVING")).status, 400);
        assert.equal((await driverLocation(otherDriver, CITY_CENTRE)).status, 400);
        assert.equal((await assignment(otherDriver)).body.data.emergency, null);

        const untouched = await Ambulance.findById(job.ambulance._id);
        assert.deepEqual(untouched.currentLocation.coordinates, job.hospital.profile.location.coordinates);
    });
});
