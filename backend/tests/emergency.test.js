const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Ambulance = require("../src/modules/ambulances/ambulance.model");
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

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const raiseSos = (patient) =>
    request(app)
        .post("/api/emergencies")
        .set(auth(patient.token))
        .send({
            patientLocation: { type: "Point", coordinates: CITY_CENTRE },
            emergencyType: "CARDIAC",
        });

const respond = (hospital, emergencyId, action) =>
    request(app)
        .put(`/api/emergencies/${emergencyId}/respond`)
        .set(auth(hospital.token))
        .send({ action });

const inbox = (hospital) =>
    request(app)
        .get("/api/emergencies/hospital/inbox")
        .set(auth(hospital.token));

describe("SOS routing", () => {
    it("routes a new SOS to the nearest emergency hospital", async () => {
        const near = await createHospital({
            coordinates: kmEastOf(CITY_CENTRE, 1),
        });
        await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 3) });
        const patient = await createPatient();

        const response = await raiseSos(patient);

        assert.equal(response.status, 201);
        assert.equal(response.body.data.status, "REQUESTED");
        assert.equal(response.body.data.hospitalId, near.profile._id);
        assert.equal(response.body.data.routingStatus, "AWAITING_HOSPITAL");
    });

    it("flags NO_HOSPITAL_AVAILABLE instead of failing when none is nearby", async () => {
        // Beyond the widest search radius (50 km by default).
        await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 80) });
        const patient = await createPatient();

        const response = await raiseSos(patient);

        assert.equal(response.status, 201);
        assert.equal(response.body.data.status, "REQUESTED");
        assert.equal(response.body.data.hospitalId, null);
        assert.equal(
            response.body.data.routingStatus,
            "NO_HOSPITAL_AVAILABLE"
        );
    });

    it("shows the SOS in the routed hospital's inbox only", async () => {
        const near = await createHospital({
            coordinates: kmEastOf(CITY_CENTRE, 1),
        });
        const far = await createHospital({
            coordinates: kmEastOf(CITY_CENTRE, 3),
        });
        const patient = await createPatient({ bloodGroup: "B+" });
        const sos = (await raiseSos(patient)).body.data;

        const nearInbox = await inbox(near);
        const farInbox = await inbox(far);

        assert.equal(nearInbox.status, 200);
        assert.equal(nearInbox.body.data.incoming.length, 1);
        assert.equal(nearInbox.body.data.incoming[0]._id, sos._id);
        // The ER sees what it needs before the patient arrives.
        assert.equal(nearInbox.body.data.incoming[0].patientId.bloodGroup, "B+");
        assert.equal(farInbox.body.data.incoming.length, 0);
    });
});

describe("Hospital responses", () => {
    it("does not let a hospital accept an SOS routed elsewhere", async () => {
        await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 1) });
        const other = await createHospital({
            coordinates: kmEastOf(CITY_CENTRE, 3),
        });
        const patient = await createPatient();
        const sos = (await raiseSos(patient)).body.data;

        const response = await respond(other, sos._id, "ACCEPT");

        assert.equal(response.status, 403);
    });

    it("passes a rejected SOS to the next hospital instead of cancelling it", async () => {
        const first = await createHospital({
            coordinates: kmEastOf(CITY_CENTRE, 1),
        });
        const second = await createHospital({
            coordinates: kmEastOf(CITY_CENTRE, 3),
        });
        const patient = await createPatient();
        const sos = (await raiseSos(patient)).body.data;

        const rejected = await respond(first, sos._id, "REJECT");

        assert.equal(rejected.status, 200);
        assert.equal(rejected.body.data.status, "REQUESTED");
        assert.equal(rejected.body.data.hospitalId, second.profile._id);
        assert.deepEqual(rejected.body.data.rejectedHospitalIds, [
            first.profile._id,
        ]);
        assert.equal((await inbox(first)).body.data.incoming.length, 0);
        assert.equal((await inbox(second)).body.data.incoming.length, 1);
    });

    it("keeps the SOS open when every nearby hospital rejects", async () => {
        const only = await createHospital();
        const patient = await createPatient();
        const sos = (await raiseSos(patient)).body.data;

        const rejected = await respond(only, sos._id, "REJECT");

        assert.equal(rejected.status, 200);
        assert.equal(rejected.body.data.status, "REQUESTED");
        assert.equal(rejected.body.data.routingStatus, "NO_HOSPITAL_AVAILABLE");
    });

    it("does not let the patient re-select a hospital that declined", async () => {
        const first = await createHospital({
            coordinates: kmEastOf(CITY_CENTRE, 1),
        });
        await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 3) });
        const patient = await createPatient();
        const sos = (await raiseSos(patient)).body.data;
        await respond(first, sos._id, "REJECT");

        const response = await request(app)
            .put(`/api/emergencies/${sos._id}/select-hospital`)
            .set(auth(patient.token))
            .send({ hospitalId: first.profile._id });

        assert.equal(response.status, 400);
    });

    it("accepts only once", async () => {
        const hospital = await createHospital();
        const patient = await createPatient();
        const sos = (await raiseSos(patient)).body.data;

        const [a, b] = await Promise.all([
            respond(hospital, sos._id, "ACCEPT"),
            respond(hospital, sos._id, "ACCEPT"),
        ]);

        assert.deepEqual([a.status, b.status].sort(), [200, 409]);

        const box = (await inbox(hospital)).body.data;
        assert.equal(box.incoming.length, 0);
        assert.equal(box.active.length, 1);
        assert.equal(box.active[0].status, "HOSPITAL_ACCEPTED");
    });
});

describe("Ambulance lifecycle", () => {
    const setUpAcceptedSos = async () => {
        const hospital = await createHospital();
        const patient = await createPatient();
        const sos = (await raiseSos(patient)).body.data;
        await respond(hospital, sos._id, "ACCEPT");
        const ambulance = await createAmbulance(hospital);

        return { hospital, patient, sos, ambulance };
    };

    const assign = (hospital, ambulanceId, emergencyId) =>
        request(app)
            .put(`/api/ambulances/${ambulanceId}/assign`)
            .set(auth(hospital.token))
            .send({ emergencyId });

    const setStatus = (hospital, ambulanceId, status) =>
        request(app)
            .put(`/api/ambulances/${ambulanceId}/status`)
            .set(auth(hospital.token))
            .send({ status });

    it("runs the full journey and frees the ambulance at the end", async () => {
        const { hospital, sos, ambulance } = await setUpAcceptedSos();

        assert.equal((await assign(hospital, ambulance._id, sos._id)).status, 200);

        const dispatched = await request(app)
            .put(`/api/ambulances/${ambulance._id}/dispatch`)
            .set(auth(hospital.token));
        assert.equal(dispatched.status, 200);
        assert.equal(dispatched.body.data.emergency.status, "AMBULANCE_DISPATCHED");

        const moved = await request(app)
            .put(`/api/ambulances/${ambulance._id}/location`)
            .set(auth(hospital.token))
            .send({ coordinates: kmEastOf(CITY_CENTRE, 0.5) });
        assert.equal(moved.status, 200);

        for (const status of [
            "ARRIVING",
            "PATIENT_PICKED_UP",
            "HOSPITAL_ARRIVED",
            "COMPLETED",
        ]) {
            const response = await setStatus(hospital, ambulance._id, status);
            assert.equal(response.status, 200, status);
            assert.equal(response.body.data.emergency.status, status);
        }

        const stored = await Ambulance.findById(ambulance._id);
        assert.equal(stored.status, "AVAILABLE");
        assert.equal(stored.assignedEmergencyId, null);
    });

    it("rejects skipping a step", async () => {
        const { hospital, sos, ambulance } = await setUpAcceptedSos();
        await assign(hospital, ambulance._id, sos._id);
        await request(app)
            .put(`/api/ambulances/${ambulance._id}/dispatch`)
            .set(auth(hospital.token));

        const response = await setStatus(hospital, ambulance._id, "COMPLETED");

        assert.equal(response.status, 400);
    });

    it("does not assign two ambulances to one emergency", async () => {
        const { hospital, sos, ambulance } = await setUpAcceptedSos();
        const second = await createAmbulance(hospital);

        const [a, b] = await Promise.all([
            assign(hospital, ambulance._id, sos._id),
            assign(hospital, second._id, sos._id),
        ]);

        // One wins; the loser gets 400 (emergency already moved on) or 409
        // (it changed mid-assignment), depending on timing.
        const statuses = [a.status, b.status];
        assert.equal(statuses.filter((s) => s === 200).length, 1);
        assert.ok(statuses.some((s) => s === 400 || s === 409));

        const assigned = await Ambulance.countDocuments({ status: "ASSIGNED" });
        assert.equal(assigned, 1);
    });

    it("frees the ambulance when the patient cancels", async () => {
        const { hospital, patient, sos, ambulance } = await setUpAcceptedSos();
        await assign(hospital, ambulance._id, sos._id);

        const cancelled = await request(app)
            .put(`/api/emergencies/${sos._id}/cancel`)
            .set(auth(patient.token))
            .send({ reason: "Feeling better" });

        assert.equal(cancelled.status, 200);
        assert.equal(cancelled.body.data.status, "CANCELLED");

        const stored = await Ambulance.findById(ambulance._id);
        assert.equal(stored.status, "AVAILABLE");
        assert.equal(stored.assignedEmergencyId, null);
    });
});
