const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Appointment = require("../src/modules/appointments/appointment.model");
const { AccessLog } = require("../src/modules/consents/consent.model");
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

const setUp = async (scopes) => {
    const hospital = await createHospital();
    const doctor = await createDoctor(hospital);
    const patient = await createPatient({
        allergies: ["Penicillin"],
        medicalHistory: [{ condition: "Type 2 diabetes", diagnosedDate: "2019-03-01" }],
    });

    if (scopes) {
        await request(app)
            .post("/api/consents")
            .set(auth(patient.token))
            .send({ doctorId: doctor.profile._id, scopes })
            .expect(201);
    }

    return { hospital, doctor, patient };
};

const summaryOf = (doctor, patient) =>
    request(app)
        .get(`/api/doctors/patients/${patient.profile._id}/summary`)
        .set(auth(doctor.token));

describe("Pre-consultation summary", () => {
    it("requires the patient's consent", async () => {
        const { doctor, patient } = await setUp(null);

        const response = await summaryOf(doctor, patient);

        assert.equal(response.status, 403);
    });

    it("fills only the sections the grant covers and logs the view", async () => {
        const { doctor, patient } = await setUp(["PROFILE"]);

        const response = await summaryOf(doctor, patient);

        assert.equal(response.status, 200);
        assert.deepEqual(
            response.body.data.conditions.map((c) => c.condition),
            ["Type 2 diabetes"]
        );
        assert.equal(response.body.data.medicines, null);
        assert.equal(response.body.data.vitals, null);
        assert.equal(response.body.data.labs, null);
        assert.equal(response.body.data.lastVisit, null);

        assert.ok(await AccessLog.findOne({ action: "VIEW_SUMMARY" }));
    });

    it("includes vitals with open alerts, and the last completed visit", async () => {
        const { hospital, doctor, patient } = await setUp(["VITALS", "APPOINTMENTS"]);

        await request(app)
            .post("/api/vitals/batch")
            .set(auth(patient.token))
            .send({
                readings: [
                    {
                        type: "SPO2",
                        value: 87,
                        measuredAt: new Date(Date.now() - 60000).toISOString(),
                        source: { kind: "WEARABLE" },
                    },
                ],
            })
            .expect(200);

        await Appointment.create({
            patientId: patient.profile._id,
            doctorId: doctor.profile._id,
            hospitalId: hospital.profile._id,
            appointmentDate: new Date(Date.now() - 7 * 86400000),
            reason: "Breathlessness",
            status: "COMPLETED",
            doctorNotes: "Advised inhaler",
            isSlotHeld: false,
        });

        const response = await summaryOf(doctor, patient);
        const { vitals, lastVisit } = response.body.data;

        assert.equal(response.status, 200);
        assert.equal(vitals.latest[0].type, "SPO2");
        assert.equal(vitals.latest[0].reading, "87 %");
        assert.equal(vitals.openAlerts[0].severity, "CRITICAL");
        assert.equal(lastVisit.reason, "Breathlessness");
        assert.equal(lastVisit.doctorNotes, "Advised inhaler");
    });

    it("reports a shared but empty visit history as false, not null", async () => {
        const { doctor, patient } = await setUp(["APPOINTMENTS", "PRESCRIPTIONS", "REPORTS"]);

        const response = await summaryOf(doctor, patient);

        assert.equal(response.body.data.lastVisit, false);
        assert.deepEqual(response.body.data.medicines.items, []);
        assert.deepEqual(response.body.data.labs.outOfRange, []);
    });
});
