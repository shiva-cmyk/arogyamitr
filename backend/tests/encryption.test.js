const { describe, it, before, after, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const request = require("supertest");

const app = require("../src/app");
const Patient = require("../src/modules/patients/patient.model");
const Appointment = require("../src/modules/appointments/appointment.model");
const Prescription = require("../src/modules/prescriptions/prescription.model");
const Report = require("../src/modules/reports/report.model");
const {
    encrypt,
    decrypt,
    keyIdOf,
    resetKeyring,
    assertEncryptionConfigured,
} = require("../src/security/fieldEncryption");
const { backfillModel } = require("../scripts/encryptBackfill");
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
    createDoctor,
} = require("./helpers/factory");

const KEY_V1 = crypto.randomBytes(32).toString("base64");
const KEY_V2 = crypto.randomBytes(32).toString("base64");
const ENV_KEYS = [
    "FIELD_ENCRYPTION_KEY",
    "FIELD_ENCRYPTION_KEY_ID",
    "FIELD_ENCRYPTION_OLD_KEYS",
    "NODE_ENV",
];
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

const useKeys = (env) => {
    for (const key of ENV_KEYS.filter((k) => k !== "NODE_ENV")) delete process.env[key];
    Object.assign(process.env, env);
    resetKeyring();
};

before(async () => {
    useKeys({ FIELD_ENCRYPTION_KEY: KEY_V1 });
    await connectTestDatabase();
});
beforeEach(clearTestDatabase);
after(async () => {
    Object.entries(savedEnv).forEach(([key, value]) =>
        value === undefined ? delete process.env[key] : (process.env[key] = value)
    );
    resetKeyring();
    await closeTestDatabase();
});

const raw = (Model, id) => Model.collection.findOne({ _id: new mongoose.Types.ObjectId(String(id)) });

const ENC = /^enc:v1:[\w-]+:[\w-]+:[\w-]+$/;

const PROFILE = {
    bloodGroup: "B+",
    allergies: ["Penicillin", "Sulfa drugs"],
    medicalHistory: [{ condition: "Type 2 diabetes", diagnosedDate: "2019-03-01", notes: "On metformin" }],
    emergencyContact: { name: "Ravi", relationship: "Husband", phone: "9876500000" },
};

const appointmentFields = (patient, doctor, hospital) => ({
    patientId: patient.profile._id,
    doctorId: doctor.profile._id,
    hospitalId: hospital.profile._id,
    appointmentDate: new Date(Date.now() + 86400000),
    reason: "Follow-up",
});

describe("Field encryption primitives", () => {
    afterEach(() => useKeys({ FIELD_ENCRYPTION_KEY: KEY_V1 }));

    it("round-trips with a key-id prefix and random IVs", () => {
        const a = encrypt("Penicillin", "patient.allergies");
        const b = encrypt("Penicillin", "patient.allergies");

        assert.match(a, ENC);
        assert.notEqual(a, b, "same plaintext, different ciphertext");
        assert.equal(decrypt(a, "patient.allergies"), "Penicillin");
        assert.equal(decrypt("legacy plaintext", "x"), "legacy plaintext");
    });

    it("binds ciphertext to its field and detects tampering", () => {
        const value = encrypt("9876500000", "patient.emergencyContact.phone");

        assert.throws(() => decrypt(value, "appointment.notes"), /decrypt/);

        const parts = value.split(":");
        parts[4] = Buffer.from("tampered").toString("base64url");
        assert.throws(() => decrypt(parts.join(":"), "patient.emergencyContact.phone"), /decrypt/);
    });

    it("refuses to start in production without a key, and rejects bad keys", () => {
        useKeys({ NODE_ENV: "production" });
        assert.throws(() => assertEncryptionConfigured(), /FIELD_ENCRYPTION_KEY is required/);

        useKeys({ NODE_ENV: "production", FIELD_ENCRYPTION_KEY: "dG9vLXNob3J0" });
        assert.throws(() => assertEncryptionConfigured(), /32 bytes/);

        process.env.NODE_ENV = savedEnv.NODE_ENV;
    });

    it("uses an ephemeral key outside production when none is configured", () => {
        useKeys({});
        assert.match(encrypt("x", "a"), ENC);
    });
});

describe("Encrypted fields in MongoDB", () => {
    it("stores patient allergies, history and emergency phone as ciphertext; the API returns plaintext", async () => {
        const patient = await createPatient(PROFILE);

        const stored = await raw(Patient, patient.profile._id);
        stored.allergies.forEach((value) => assert.match(value, ENC));
        assert.match(stored.medicalHistory[0].condition, ENC);
        assert.match(stored.medicalHistory[0].notes, ENC);
        assert.ok(stored.medicalHistory[0].diagnosedDate instanceof Date, "dates stay queryable");
        assert.match(stored.emergencyContact.phone, ENC);
        assert.equal(stored.emergencyContact.name, "Ravi");
        assert.equal(JSON.stringify(stored).includes("Penicillin"), false);
        assert.equal(JSON.stringify(stored).includes("9876500000"), false);

        // Create response and later reads are plaintext.
        assert.deepEqual(patient.profile.allergies, PROFILE.allergies);
        const read = await request(app).get("/api/patients/profile").set(auth(patient.token)).expect(200);
        assert.deepEqual(read.body.data.allergies, PROFILE.allergies);
        assert.equal(read.body.data.medicalHistory[0].condition, "Type 2 diabetes");
        assert.equal(read.body.data.emergencyContact.phone, "9876500000");
        assert.equal(read.body.data.id, undefined, "response shape unchanged");
    });

    it("encrypts values written through update queries", async () => {
        const patient = await createPatient(PROFILE);

        const updated = await request(app)
            .put("/api/patients/profile")
            .set(auth(patient.token))
            .send({
                allergies: ["Latex"],
                emergencyContact: { name: "Ravi", phone: "9000011111" },
                medicalHistory: [{ condition: "Hypertension" }],
            })
            .expect(200);

        assert.deepEqual(updated.body.data.allergies, ["Latex"]);
        assert.equal(updated.body.data.emergencyContact.phone, "9000011111");

        const stored = await raw(Patient, patient.profile._id);
        assert.match(stored.allergies[0], ENC);
        assert.match(stored.emergencyContact.phone, ENC);
        assert.match(stored.medicalHistory[0].condition, ENC);

        // Dotted-path updates are encrypted too, and lean reads decrypt.
        await Patient.updateOne(
            { _id: patient.profile._id },
            { $set: { "emergencyContact.phone": "9222233333" }, $push: { allergies: "Dust" } }
        );
        const after = await raw(Patient, patient.profile._id);
        assert.match(after.emergencyContact.phone, ENC);
        assert.match(after.allergies[1], ENC);

        const lean = await Patient.findById(patient.profile._id).lean();
        assert.equal(lean.emergencyContact.phone, "9222233333");
        assert.deepEqual(lean.allergies, ["Latex", "Dust"]);
    });

    it("trims before encrypting and validates length on the plaintext", async () => {
        const hospital = await createHospital();
        const doctor = await createDoctor(hospital);
        const patient = await createPatient();

        const appointment = await Appointment.create({
            ...appointmentFields(patient, doctor, hospital),
            notes: "  Knee pain since Monday  ",
            doctorNotes: "x".repeat(1000),
        });

        assert.equal(appointment.notes, "Knee pain since Monday");
        const stored = await raw(Appointment, appointment._id);
        assert.match(stored.notes, ENC);
        assert.ok(stored.doctorNotes.length > 1000, "ciphertext is longer than the limit");

        await assert.rejects(
            Appointment.create({
                ...appointmentFields(patient, doctor, hospital),
                appointmentDate: new Date(Date.now() + 2 * 86400000),
                doctorNotes: "x".repeat(1001),
            }),
            /doctorNotes/
        );
    });

    it("covers appointments, prescriptions and report text, including lean and update reads", async () => {
        const hospital = await createHospital();
        const doctor = await createDoctor(hospital);
        const patient = await createPatient();

        const appointment = await Appointment.create({
            ...appointmentFields(patient, doctor, hospital),
            notes: "Chest pain",
        });
        await Appointment.findByIdAndUpdate(appointment._id, {
            $set: { doctorNotes: "ECG normal" },
        });

        const prescription = await Prescription.create({
            appointmentId: appointment._id,
            patientId: patient.profile._id,
            doctorId: doctor.profile._id,
            hospitalId: hospital.profile._id,
            diagnosis: "Stable angina",
            clinicalNotes: "Review lipids in 2 weeks",
            medicines: [{ name: "Aspirin", dosage: "75 mg", frequency: "OD", duration: "30 days" }],
        });

        const report = await Report.create({
            patientId: patient.profile._id,
            uploadedBy: patient.userId,
            reportType: "BLOOD_TEST",
            title: "CBC",
            reportDate: new Date(),
            fileUrl: "https://example.com/cbc.pdf",
        });
        await Report.updateOne(
            { _id: report._id },
            { $set: { "analysis.extractedText": "Hemoglobin 11.2 g/dL" } }
        );

        assert.match((await raw(Appointment, appointment._id)).notes, ENC);
        assert.match((await raw(Appointment, appointment._id)).doctorNotes, ENC);
        assert.match((await raw(Prescription, prescription._id)).clinicalNotes, ENC);
        assert.match((await raw(Report, report._id)).analysis.extractedText, ENC);

        const lean = await Appointment.findById(appointment._id).lean();
        assert.equal(lean.doctorNotes, "ECG normal");
        assert.equal(lean.notes, "Chest pain");
        const leanList = await Prescription.find({ _id: prescription._id }).lean();
        assert.equal(leanList[0].clinicalNotes, "Review lipids in 2 weeks");
        const hydrated = await Report.findById(report._id);
        assert.equal(hydrated.analysis.extractedText, "Hemoglobin 11.2 g/dL");
        assert.equal(hydrated.toObject().analysis.extractedText, "Hemoglobin 11.2 g/dL");
    });

    it("decrypts patient data a consented doctor views", async () => {
        const hospital = await createHospital();
        const doctor = await createDoctor(hospital);
        const patient = await createPatient(PROFILE);

        await request(app)
            .post("/api/consents")
            .set(auth(patient.token))
            .send({ doctorId: doctor.profile._id, scopes: ["PROFILE"] })
            .expect(201);

        const record = await request(app)
            .get(`/api/doctors/patients/${patient.profile._id}`)
            .set(auth(doctor.token))
            .expect(200);

        assert.deepEqual(record.body.data.patient.allergies, PROFILE.allergies);
        assert.equal(record.body.data.patient.emergencyContact.phone, "9876500000");
        assert.equal(record.body.data.patient.medicalHistory[0].condition, "Type 2 diabetes");
    });

    it("decrypts the populated patient in a hospital's SOS inbox", async () => {
        const hospital = await createHospital();
        const patient = await createPatient(PROFILE);

        await request(app)
            .post("/api/emergencies")
            .set(auth(patient.token))
            .send({ patientLocation: { type: "Point", coordinates: CITY_CENTRE } })
            .expect(201);

        const inbox = await request(app)
            .get("/api/emergencies/hospital/inbox")
            .set(auth(hospital.token))
            .expect(200);

        const sosPatient = inbox.body.data.incoming[0].patientId;
        assert.deepEqual(sosPatient.allergies, PROFILE.allergies);
        assert.equal(sosPatient.emergencyContact.phone, "9876500000");
        assert.equal(sosPatient.medicalHistory[0].condition, "Type 2 diabetes");
    });
});

describe("Encrypted fields in newer features", () => {
    it("FHIR export carries decrypted clinical notes", async () => {
        const hospital = await createHospital();
        const doctor = await createDoctor(hospital);
        const patient = await createPatient(PROFILE);

        const appointment = await Appointment.create({
            ...appointmentFields(patient, doctor, hospital),
            appointmentDate: new Date(Date.now() - 86400000),
            status: "COMPLETED",
            doctorNotes: "BP well controlled on amlodipine",
        });
        await Prescription.create({
            appointmentId: appointment._id,
            patientId: patient.profile._id,
            doctorId: doctor.profile._id,
            hospitalId: hospital.profile._id,
            diagnosis: "Hypertension",
            clinicalNotes: "Recheck in 4 weeks",
            medicines: [{ name: "Amlodipine", dosage: "5 mg", frequency: "Once daily", duration: "30 days" }],
        });

        const response = await request(app)
            .get("/api/fhir/patients/me/bundle?type=all")
            .set(auth(patient.token))
            .buffer(true)
            .parse((res, done) => {
                let text = "";
                res.on("data", (chunk) => (text += chunk));
                res.on("end", () => done(null, text));
            });

        assert.equal(response.status, 200);
        assert.equal(response.body.includes("enc:v1:"), false, "no ciphertext in FHIR");
        assert.ok(response.body.includes("BP well controlled on amlodipine"));
    });

    it("a guardian's dependant list (lean query) shows plaintext allergies", async () => {
        const guardian = await createPatient();

        const created = await request(app)
            .post("/api/caregivers/dependants")
            .set(auth(guardian.token))
            .send({ name: "Lakshmi", relationship: "Mother", allergies: ["Sulfa drugs"] });
        assert.equal(created.status, 201, JSON.stringify(created.body));

        const stored = await Patient.collection.findOne({ managedBy: new mongoose.Types.ObjectId(guardian.userId) });
        assert.match(stored.allergies[0], ENC);

        const list = await request(app).get("/api/caregivers/dependants").set(auth(guardian.token)).expect(200);
        assert.deepEqual(list.body.data[0].allergies, ["Sulfa drugs"]);
    });
});

describe("Backfill and key rotation", () => {
    afterEach(() => useKeys({ FIELD_ENCRYPTION_KEY: KEY_V1 }));

    it("encrypts legacy plaintext in place, idempotently", async () => {
        const userId = new mongoose.Types.ObjectId();
        const { insertedId } = await Patient.collection.insertOne({
            userId,
            allergies: ["Peanuts"],
            medicalHistory: [{ _id: new mongoose.Types.ObjectId(), condition: "Asthma", diagnosedDate: new Date("2010-01-01") }],
            emergencyContact: { name: "Meena", phone: "9000000001" },
        });

        const first = await backfillModel(Patient, { dryRun: false });
        assert.equal(first.updated, 1);

        const stored = await raw(Patient, insertedId);
        assert.match(stored.allergies[0], ENC);
        assert.match(stored.medicalHistory[0].condition, ENC);
        assert.ok(stored.medicalHistory[0].diagnosedDate instanceof Date, "other fields kept");
        assert.ok(stored.medicalHistory[0]._id, "subdocument id kept");
        assert.match(stored.emergencyContact.phone, ENC);
        assert.equal(stored.emergencyContact.name, "Meena");

        const second = await backfillModel(Patient, { dryRun: false });
        assert.equal(second.updated, 0, "idempotent");

        const read = await Patient.findById(insertedId);
        assert.deepEqual([...read.allergies], ["Peanuts"]);
        assert.equal(read.medicalHistory[0].condition, "Asthma");
    });

    it("reads old-key data after rotation and re-encrypts it with the new key", async () => {
        const patient = await createPatient(PROFILE);
        assert.equal(keyIdOf((await raw(Patient, patient.profile._id)).allergies[0]), "v1");

        useKeys({
            FIELD_ENCRYPTION_KEY: KEY_V2,
            FIELD_ENCRYPTION_KEY_ID: "v2",
            FIELD_ENCRYPTION_OLD_KEYS: `v1:${KEY_V1}`,
        });

        // Old values still readable; new writes use v2.
        const read = await request(app).get("/api/patients/profile").set(auth(patient.token)).expect(200);
        assert.deepEqual(read.body.data.allergies, PROFILE.allergies);

        const result = await backfillModel(Patient, { dryRun: false });
        assert.equal(result.updated, 1);

        const stored = await raw(Patient, patient.profile._id);
        assert.equal(keyIdOf(stored.allergies[0]), "v2");
        assert.equal(keyIdOf(stored.emergencyContact.phone), "v2");
        assert.equal(keyIdOf(stored.medicalHistory[0].condition), "v2");

        // Once rotated, the old key can be retired.
        useKeys({ FIELD_ENCRYPTION_KEY: KEY_V2, FIELD_ENCRYPTION_KEY_ID: "v2" });
        const after = await request(app).get("/api/patients/profile").set(auth(patient.token)).expect(200);
        assert.equal(after.body.data.emergencyContact.phone, "9876500000");
    });

    it("fails closed when the key for a value is missing", async () => {
        const patient = await createPatient(PROFILE);

        useKeys({ FIELD_ENCRYPTION_KEY: KEY_V2, FIELD_ENCRYPTION_KEY_ID: "v2" });

        const response = await request(app).get("/api/patients/profile").set(auth(patient.token));
        assert.equal(response.status, 500);
        assert.equal(JSON.stringify(response.body).includes("enc:"), false, "no ciphertext leaked");
    });
});
