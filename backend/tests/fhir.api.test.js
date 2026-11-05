const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Appointment = require("../src/modules/appointments/appointment.model");
const Prescription = require("../src/modules/prescriptions/prescription.model");
const Report = require("../src/modules/reports/report.model");
const { Vital } = require("../src/modules/vitals/vital.model");
const { AccessLog } = require("../src/modules/consents/consent.model");
const { validateDocumentBundle } = require("../src/modules/fhir/fhir.validate");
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
    const hospital = await createHospital({ hfrId: "IN3610000001" });
    const doctor = await createDoctor(hospital, { hprId: "71 1234 5678 9012" });
    const patient = await createPatient({ gender: "FEMALE", dateOfBirth: "1980-01-02" });
    const patientId = patient.profile._id;

    const appointment = await Appointment.create({
        patientId,
        doctorId: doctor.profile._id,
        hospitalId: hospital.profile._id,
        appointmentDate: new Date(Date.now() - 3 * 86400000),
        reason: "Headache",
        status: "COMPLETED",
        doctorNotes: "Tension headache likely.",
    });

    // A cancelled visit is not a consultation record.
    await Appointment.create({
        patientId,
        doctorId: doctor.profile._id,
        hospitalId: hospital.profile._id,
        appointmentDate: new Date(Date.now() - 5 * 86400000),
        reason: "Cancelled visit",
        status: "CANCELLED",
        isSlotHeld: false,
    });

    await Prescription.create({
        appointmentId: appointment._id,
        patientId,
        doctorId: doctor.profile._id,
        hospitalId: hospital.profile._id,
        diagnosis: "Tension headache",
        medicines: [{ name: "Paracetamol", dosage: "500 mg", frequency: "TDS", duration: "3 days" }],
    });

    await Report.create({
        patientId,
        uploadedBy: patient.userId,
        reportType: "BLOOD_TEST",
        title: "CBC",
        reportDate: new Date("2026-10-01"),
        fileUrl: "https://lab.example.com/cbc.pdf",
        analysis: {
            status: "COMPLETED",
            labResults: [{ name: "Hemoglobin", code: "hemoglobin", value: 13, unit: "g/dL", referenceMin: 12, referenceMax: 15, flag: "WITHIN_RANGE" }],
        },
    });

    // Not a diagnostic report: excluded from DiagnosticReportRecord.
    await Report.create({
        patientId,
        uploadedBy: patient.userId,
        reportType: "DISCHARGE_SUMMARY",
        title: "Discharge",
        reportDate: new Date("2026-09-01"),
        fileUrl: "https://lab.example.com/ds.pdf",
    });

    await Vital.create([
        { patientId, type: "HEART_RATE", value: 72, unit: "bpm", measuredAt: new Date(Date.now() - 86400000), source: { kind: "MANUAL" } },
        { patientId, type: "BLOOD_PRESSURE", systolic: 120, diastolic: 80, unit: "mmHg", measuredAt: new Date(Date.now() - 86400000), source: { kind: "MANUAL" } },
        // Outside the default 30-day window.
        { patientId, type: "HEART_RATE", value: 90, unit: "bpm", measuredAt: new Date(Date.now() - 60 * 86400000), source: { kind: "MANUAL" } },
    ]);

    return { hospital, doctor, patient };
};

const documentsOf = (collection) => collection.entry.map((e) => e.resource);

const recordProfile = (document) => document.entry[0].resource.meta.profile[0].split("/").pop();

const parse = (response) => JSON.parse(response.text);

describe("FHIR export: patient", () => {
    it("returns all record types as valid document bundles", async () => {
        const { patient } = await setUp();

        const response = await request(app)
            .get("/api/fhir/patients/me/bundle?type=all")
            .set(auth(patient.token))
            .buffer(true)
            .parse((res, cb) => {
                let data = "";
                res.on("data", (chunk) => { data += chunk; });
                res.on("end", () => cb(null, data));
            });

        assert.equal(response.status, 200);
        assert.match(response.headers["content-type"], /^application\/fhir\+json/);
        assert.equal(response.headers["cache-control"], "no-store");

        const collection = JSON.parse(response.body);
        assert.equal(collection.resourceType, "Bundle");
        assert.equal(collection.type, "collection");

        const documents = documentsOf(collection);
        assert.deepEqual(documents.map(recordProfile).sort(), [
            "DiagnosticReportRecord",
            "OPConsultRecord",
            "PrescriptionRecord",
            "WellnessRecord",
        ]);
        documents.forEach((document) => assert.deepEqual(validateDocumentBundle(document), []));

        const wellness = documents.find((d) => recordProfile(d) === "WellnessRecord");
        const observations = wellness.entry.filter((e) => e.resource.resourceType === "Observation");
        assert.equal(observations.length, 2); // the 60-day-old reading is outside the window

        // Registry ids flow through, normalised.
        const prescription = documents.find((d) => recordProfile(d) === "PrescriptionRecord");
        const practitioner = prescription.entry.find((e) => e.resource.resourceType === "Practitioner").resource;
        assert.equal(practitioner.identifier[0].value, "71-1234-5678-9012");
        const organization = prescription.entry.find((e) => e.resource.resourceType === "Organization").resource;
        assert.equal(organization.identifier[0].value, "IN3610000001");
    });

    it("filters by type and widens the wellness window with days", async () => {
        const { patient } = await setUp();

        const prescriptions = await request(app)
            .get("/api/fhir/patients/me/bundle?type=prescriptions")
            .set(auth(patient.token));
        assert.equal(prescriptions.status, 200);
        assert.deepEqual(documentsOf(parse(prescriptions)).map(recordProfile), ["PrescriptionRecord"]);

        const wellness = await request(app)
            .get("/api/fhir/patients/me/bundle?type=wellness&days=90")
            .set(auth(patient.token));
        const [document] = documentsOf(parse(wellness));
        assert.equal(document.entry.filter((e) => e.resource.resourceType === "Observation").length, 3);
    });

    it("rejects unknown types and bad windows", async () => {
        const { patient } = await setUp();

        const badType = await request(app).get("/api/fhir/patients/me/bundle?type=everything").set(auth(patient.token));
        assert.equal(badType.status, 400);
        assert.ok(badType.body.errors.type);

        const badDays = await request(app).get("/api/fhir/patients/me/bundle?type=wellness&days=0").set(auth(patient.token));
        assert.equal(badDays.status, 400);
    });

    it("is for patients only", async () => {
        const { doctor } = await setUp();
        const response = await request(app).get("/api/fhir/patients/me/bundle").set(auth(doctor.token));
        assert.equal(response.status, 403);
    });
});

describe("FHIR export: doctor (consent-gated)", () => {
    const exportFor = (doctor, patient, type = "all") =>
        request(app)
            .get(`/api/fhir/doctors/patients/${patient.profile._id}/bundle?type=${type}`)
            .set(auth(doctor.token));

    const grant = (patient, doctor, scopes) =>
        request(app)
            .post("/api/consents")
            .set(auth(patient.token))
            .send({ doctorId: doctor.profile._id, scopes })
            .expect(201);

    it("refuses without consent and logs nothing", async () => {
        const { doctor, patient } = await setUp();

        const response = await exportFor(doctor, patient);

        assert.equal(response.status, 403);
        assert.equal(await AccessLog.countDocuments(), 0);
    });

    it("exports only the granted record types and logs each scope", async () => {
        const { doctor, patient } = await setUp();
        await grant(patient, doctor, ["PRESCRIPTIONS", "VITALS"]);

        const response = await exportFor(doctor, patient);

        assert.equal(response.status, 200);
        assert.match(response.headers["content-type"], /^application\/fhir\+json/);
        assert.deepEqual(documentsOf(parse(response)).map(recordProfile).sort(), ["PrescriptionRecord", "WellnessRecord"]);

        const logs = await AccessLog.find().lean();
        assert.deepEqual(logs.map((l) => l.action), ["EXPORT_FHIR", "EXPORT_FHIR"]);
        assert.deepEqual(logs.map((l) => l.scopes[0]).sort(), ["PRESCRIPTIONS", "VITALS"]);

        const patientLog = await request(app).get("/api/consents/access-log").set(auth(patient.token));
        assert.equal(patientLog.body.data.length, 2);
    });

    it("hides demographics unless PROFILE is shared", async () => {
        const { doctor, patient } = await setUp();
        await grant(patient, doctor, ["PRESCRIPTIONS"]);

        const minimal = await exportFor(doctor, patient, "prescriptions");
        const fhirPatient = (response) =>
            documentsOf(parse(response))[0].entry.find((e) => e.resource.resourceType === "Patient").resource;
        assert.equal(fhirPatient(minimal).gender, undefined);
        assert.equal(fhirPatient(minimal).birthDate, undefined);

        await grant(patient, doctor, ["PROFILE"]);
        const full = await exportFor(doctor, patient, "prescriptions");
        assert.equal(fhirPatient(full).gender, "female");
        assert.equal(fhirPatient(full).birthDate, "1980-01-02");
    });

    it("refuses a type the grant does not cover", async () => {
        const { doctor, patient } = await setUp();
        await grant(patient, doctor, ["PRESCRIPTIONS"]);

        const response = await exportFor(doctor, patient, "reports");

        assert.equal(response.status, 403);
    });

    it("stops working once the patient revokes", async () => {
        const { doctor, patient } = await setUp();
        const created = await grant(patient, doctor, ["PRESCRIPTIONS"]);
        await request(app).put(`/api/consents/${created.body.data._id}/revoke`).set(auth(patient.token)).expect(200);

        const response = await exportFor(doctor, patient, "prescriptions");

        assert.equal(response.status, 403);
    });

    it("validates the patient id", async () => {
        const { doctor } = await setUp();
        const response = await request(app)
            .get("/api/fhir/doctors/patients/not-an-id/bundle")
            .set(auth(doctor.token));
        assert.equal(response.status, 400);
    });
});

describe("Registry ids (HPR / HFR)", () => {
    it("validates and normalises doctor HPR ids", async () => {
        const hospital = await createHospital();
        const doctor = await createDoctor(hospital);

        const bad = await request(app).put("/api/doctors/profile").set(auth(doctor.token)).send({ hprId: "12345" });
        assert.equal(bad.status, 400);
        assert.ok(bad.body.errors.hprId);

        const good = await request(app).put("/api/doctors/profile").set(auth(doctor.token)).send({ hprId: "71123456789012" });
        assert.equal(good.status, 200);
        assert.equal(good.body.data.hprId, "71-1234-5678-9012");
        // A registry id is not a licence change: verification is kept.
        assert.equal(good.body.data.isVerified, true);

        const cleared = await request(app).put("/api/doctors/profile").set(auth(doctor.token)).send({ hprId: "" });
        assert.equal(cleared.body.data.hprId, null);
    });

    it("validates and normalises hospital HFR ids", async () => {
        const hospital = await createHospital();

        const bad = await request(app).put("/api/hospitals/profile").set(auth(hospital.token)).send({ hfrId: "HFR-1" });
        assert.equal(bad.status, 400);
        assert.ok(bad.body.errors.hfrId);

        const good = await request(app).put("/api/hospitals/profile").set(auth(hospital.token)).send({ hfrId: "in2910000123" });
        assert.equal(good.status, 200);
        assert.equal(good.body.data.hfrId, "IN2910000123");
    });
});
