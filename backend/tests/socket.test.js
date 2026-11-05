const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const request = require("supertest");
const { io: connect } = require("socket.io-client");

const app = require("../src/app");
const { initSocket } = require("../src/config/socket");
const {
    connectTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const {
    CITY_CENTRE,
    auth,
    createPatient,
    createHospital,
    createAmbulance,
    createDriverLogin,
    kmEastOf,
} = require("./helpers/factory");

let server;
let url;
const clients = [];

const openClient = (token) => {
    const client = connect(url, {
        auth: token ? { token } : {},
        reconnection: false,
        transports: ["websocket"],
    });

    clients.push(client);

    return client;
};

const waitFor = (client, event) =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(
            () => reject(new Error(`Timed out waiting for ${event}`)),
            5000
        );

        client.once(event, (payload) => {
            clearTimeout(timer);
            resolve(payload);
        });
    });

const joinEmergency = (client, emergencyId) =>
    new Promise((resolve) => {
        client.emit("join_emergency", emergencyId, resolve);
    });

before(async () => {
    await connectTestDatabase();

    server = http.createServer(app);
    initSocket(server);

    await new Promise((resolve) => server.listen(0, resolve));
    url = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    clients.forEach((client) => client.close());
    await new Promise((resolve) => server.close(resolve));
    await closeTestDatabase();
});

describe("Socket.IO security and realtime events", () => {
    it("rejects connections without a token", async () => {
        const error = await waitFor(openClient(), "connect_error");

        assert.equal(error.message, "Authentication required");
    });

    it("rejects connections with an invalid token", async () => {
        const error = await waitFor(
            openClient("not-a-real-token"),
            "connect_error"
        );

        assert.equal(error.message, "Authentication required");
    });

    it("lets only the owner and routed hospital follow an emergency", async () => {
        const hospital = await createHospital();
        const otherHospital = await createHospital({
            coordinates: kmEastOf(CITY_CENTRE, 8),
        });
        const owner = await createPatient();
        const stranger = await createPatient();

        const hospitalClient = openClient(hospital.token);
        await waitFor(hospitalClient, "connect");

        // The routed hospital is alerted as soon as the SOS is raised.
        const incoming = waitFor(hospitalClient, "emergency:incoming");

        const sos = (
            await request(app)
                .post("/api/emergencies")
                .set(auth(owner.token))
                .send({
                    patientLocation: {
                        type: "Point",
                        coordinates: CITY_CENTRE,
                    },
                })
        ).body.data;

        assert.equal((await incoming).emergencyId, sos._id);

        const ownerClient = openClient(owner.token);
        const strangerClient = openClient(stranger.token);
        const otherHospitalClient = openClient(otherHospital.token);

        await Promise.all([
            waitFor(ownerClient, "connect"),
            waitFor(strangerClient, "connect"),
            waitFor(otherHospitalClient, "connect"),
        ]);

        assert.equal((await joinEmergency(ownerClient, sos._id)).success, true);
        assert.equal(
            (await joinEmergency(hospitalClient, sos._id)).success,
            true
        );
        assert.equal(
            (await joinEmergency(strangerClient, sos._id)).success,
            false
        );
        assert.equal(
            (await joinEmergency(otherHospitalClient, sos._id)).success,
            false
        );

        // Status changes reach the patient with timestamps for the timeline.
        const statusUpdate = waitFor(ownerClient, "emergency:status");

        await request(app)
            .put(`/api/emergencies/${sos._id}/respond`)
            .set(auth(hospital.token))
            .send({ action: "ACCEPT" })
            .expect(200);

        const update = await statusUpdate;
        assert.equal(update.status, "HOSPITAL_ACCEPTED");
        assert.ok(update.hospitalAcceptedAt);
    });
});

describe("Driver realtime", () => {
    it("joins the driver to their own emergency only and streams location with an ETA", async () => {
        // Far from the other tests' hospitals (this file shares one database).
        const base = kmEastOf(CITY_CENTRE, 200);
        const hospital = await createHospital({ coordinates: base });
        const patient = await createPatient();
        const ambulance = await createAmbulance(hospital);
        const otherAmbulance = await createAmbulance(hospital);
        const driver = await createDriverLogin(hospital, ambulance);
        const otherDriver = await createDriverLogin(hospital, otherAmbulance);

        const driverClient = openClient(driver.token);
        const otherDriverClient = openClient(otherDriver.token);
        const hospitalClient = openClient(hospital.token);
        await Promise.all([
            waitFor(driverClient, "connect"),
            waitFor(otherDriverClient, "connect"),
            waitFor(hospitalClient, "connect"),
        ]);

        const sos = (
            await request(app)
                .post("/api/emergencies")
                .set(auth(patient.token))
                .send({ patientLocation: { type: "Point", coordinates: base } })
        ).body.data;
        await request(app)
            .put(`/api/emergencies/${sos._id}/respond`)
            .set(auth(hospital.token))
            .send({ action: "ACCEPT" })
            .expect(200);

        // Before assignment the driver has no business with this SOS.
        assert.equal((await joinEmergency(driverClient, sos._id)).success, false);

        const assigned = waitFor(driverClient, "driver:assignment");
        await request(app)
            .put(`/api/ambulances/${ambulance._id}/assign`)
            .set(auth(hospital.token))
            .send({ emergencyId: sos._id })
            .expect(200);
        assert.equal((await assigned).emergencyId, sos._id);

        assert.equal((await joinEmergency(driverClient, sos._id)).success, true);
        assert.equal((await joinEmergency(otherDriverClient, sos._id)).success, false);

        // Server-side join: the driver hears status changes without asking.
        const dispatched = waitFor(driverClient, "emergency:status");
        await request(app)
            .put(`/api/ambulances/${ambulance._id}/dispatch`)
            .set(auth(hospital.token))
            .expect(200);
        assert.equal((await dispatched).status, "AMBULANCE_DISPATCHED");

        const ownerClient = openClient(patient.token);
        await waitFor(ownerClient, "connect");
        await joinEmergency(ownerClient, sos._id);

        const patientSees = waitFor(ownerClient, "ambulance:location");
        const consoleSees = waitFor(hospitalClient, "ambulance:location");
        await request(app)
            .put("/api/driver/location")
            .set(auth(driver.token))
            .send({ coordinates: kmEastOf(base, 2.7) })
            .expect(200);

        const payload = await patientSees;
        assert.equal(payload.emergencyId, sos._id);
        assert.equal(payload.etaMinutes, 6);
        assert.equal(payload.etaTarget, "PATIENT");
        assert.equal(payload.etaIsEstimate, true);
        assert.equal((await consoleSees).etaMinutes, 6);
    });
});
