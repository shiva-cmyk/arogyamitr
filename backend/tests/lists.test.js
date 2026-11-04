const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Appointment = require("../src/modules/appointments/appointment.model");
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

let hospital;
let doctor;
let patient;

before(async () => {
    await connectTestDatabase();
    await clearTestDatabase();

    hospital = await createHospital();
    doctor = await createDoctor(hospital, { specialization: "Cardiology" });
    patient = await createPatient();

    // A completed past consultation, created directly (slots are future-only).
    const appointment = await Appointment.create({
        patientId: patient.profile._id,
        doctorId: doctor.profile._id,
        hospitalId: hospital.profile._id,
        appointmentDate: new Date(Date.now() - 86400000),
        reason: "Palpitations",
        status: "COMPLETED",
    });

    await request(app)
        .post("/api/prescriptions")
        .set(auth(doctor.token))
        .send({
            appointmentId: appointment._id,
            patientId: patient.profile._id,
            hospitalId: hospital.profile._id,
            diagnosis: "Sinus tachycardia",
            medicines: [
                {
                    name: "Metoprolol",
                    dosage: "25 mg",
                    frequency: "Twice daily",
                    duration: "14 days",
                },
            ],
        })
        .expect(201);
});

after(closeTestDatabase);

describe("Lists include the names screens need", () => {
    it("shows the doctor's name on the patient's appointments", async () => {
        const response = await request(app)
            .get("/api/appointments/my")
            .set(auth(patient.token));

        assert.equal(response.body.data[0].doctorId.userId.name, "DOCTOR User");
    });

    it("shows the patient's name on the doctor's appointments", async () => {
        const response = await request(app)
            .get("/api/appointments/doctor")
            .set(auth(doctor.token));

        assert.equal(response.body.data[0].patientId.userId.name, "PATIENT User");
    });

    it("lists a hospital's appointments with both names", async () => {
        const response = await request(app)
            .get("/api/appointments/hospital")
            .set(auth(hospital.token));

        assert.equal(response.status, 200);
        assert.equal(response.body.data.length, 1);
        assert.equal(response.body.data[0].doctorId.userId.name, "DOCTOR User");
        assert.equal(response.body.data[0].patientId.userId.name, "PATIENT User");
    });

    it("lists the prescriptions a doctor wrote", async () => {
        const response = await request(app)
            .get("/api/prescriptions/doctor")
            .set(auth(doctor.token));

        assert.equal(response.status, 200);
        assert.equal(response.body.data[0].diagnosis, "Sinus tachycardia");
        assert.equal(response.body.data[0].patientId.userId.name, "PATIENT User");
    });

    it("shows the prescribing doctor's name to the patient", async () => {
        const response = await request(app)
            .get("/api/prescriptions/my")
            .set(auth(patient.token));

        assert.equal(response.body.data[0].doctorId.userId.name, "DOCTOR User");
    });

    it("keeps role boundaries on the new lists", async () => {
        await request(app)
            .get("/api/appointments/hospital")
            .set(auth(patient.token))
            .expect(403);
        await request(app)
            .get("/api/prescriptions/doctor")
            .set(auth(patient.token))
            .expect(403);
    });
});
