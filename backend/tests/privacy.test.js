const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const request = require("supertest");

const app = require("../src/app");
const User = require("../src/modules/auth/auth.model");
const Session = require("../src/modules/auth/session.model");
const Patient = require("../src/modules/patients/patient.model");
const Appointment = require("../src/modules/appointments/appointment.model");
const Prescription = require("../src/modules/prescriptions/prescription.model");
const Report = require("../src/modules/reports/report.model");
const Emergency = require("../src/modules/emergencies/emergency.model");
const Notification = require("../src/modules/notifications/notification.model");
const PrivacyRequest = require("../src/modules/privacy/privacy.model");
const { AccessGrant, AccessLog } = require("../src/modules/consents/consent.model");
const { Vital } = require("../src/modules/vitals/vital.model");
const { processDueErasures } = require("../src/modules/privacy/privacy.service");
const { MedicationSchedule, DoseLog } = require("../src/modules/medications/medication.model");
const { CaregiverLink } = require("../src/modules/caregivers/caregiver.model");
const Consultation = require("../src/modules/consultations/consultation.model");
const Message = require("../src/modules/messages/message.model");
const Device = require("../src/modules/devices/device.model");
const { outbox, clearOutbox } = require("../src/services/email");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const {
    PASSWORD,
    CITY_CENTRE,
    auth,
    createPatient,
    createHospital,
    createDoctor,
} = require("./helpers/factory");

before(connectTestDatabase);
beforeEach(async () => {
    await clearTestDatabase();
    clearOutbox();
});
after(async () => {
    await closeTestDatabase();
    fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true });
});

const PDF = Buffer.from("%PDF-1.4\nHemoglobin 11.2 g/dL\n%%EOF");
const DAY = 86400000;

const PROFILE = {
    bloodGroup: "B+",
    dateOfBirth: "1979-06-14",
    allergies: ["Penicillin"],
    medicalHistory: [{ condition: "Type 2 diabetes" }],
    emergencyContact: { name: "Ravi", phone: "9876500000" },
};

// A patient with something in every part of their record.
const seedPatient = async () => {
    const hospital = await createHospital();
    const doctor = await createDoctor(hospital);
    const patient = await createPatient(PROFILE);

    const upload = await request(app)
        .post("/api/reports/upload")
        .set(auth(patient.token))
        .attach("file", PDF, "cbc.pdf")
        .field("reportType", "BLOOD_TEST")
        .field("title", "CBC November")
        .field("reportDate", "2026-11-01")
        .expect(201);

    await request(app)
        .post("/api/vitals/batch")
        .set(auth(patient.token))
        .send({
            readings: [
                {
                    type: "HEART_RATE",
                    value: 72,
                    measuredAt: new Date(Date.now() - 3600000).toISOString(),
                    source: { kind: "MANUAL" },
                },
            ],
        })
        .expect((res) => assert.ok(res.status < 300, JSON.stringify(res.body)));

    await request(app)
        .post("/api/consents")
        .set(auth(patient.token))
        .send({ doctorId: doctor.profile._id, scopes: ["PROFILE", "REPORTS"] })
        .expect(201);

    // The doctor opens the record, which is logged.
    await request(app)
        .get(`/api/doctors/patients/${patient.profile._id}`)
        .set(auth(doctor.token))
        .expect(200);

    const appointment = await Appointment.create({
        patientId: patient.profile._id,
        doctorId: doctor.profile._id,
        hospitalId: hospital.profile._id,
        appointmentDate: new Date(Date.now() - 2 * DAY),
        reason: "Chest discomfort",
        notes: "Pain when climbing stairs",
        doctorNotes: "ECG normal",
        status: "COMPLETED",
    });

    const prescription = await Prescription.create({
        appointmentId: appointment._id,
        patientId: patient.profile._id,
        doctorId: doctor.profile._id,
        hospitalId: hospital.profile._id,
        diagnosis: "Stable angina",
        clinicalNotes: "Review lipids",
        medicines: [{ name: "Aspirin", dosage: "75 mg", frequency: "OD", duration: "30 days" }],
    });

    await Notification.create({
        userId: patient.userId,
        type: "REMINDER_24H",
        title: "Appointment tomorrow",
    });

    const emergency = await Emergency.create({
        patientId: patient.profile._id,
        patientLocation: { type: "Point", coordinates: [78.486712, 17.385044] },
        description: "Collapsed at home",
        status: "COMPLETED",
    });

    return {
        hospital,
        doctor,
        patient,
        report: upload.body.data,
        appointment,
        prescription,
        emergency,
    };
};

const storedFilePath = async (reportId) => {
    const report = await Report.findById(reportId).select("+storageKey");
    return path.join(process.env.UPLOAD_DIR, report.storageKey);
};

// Medicines, video consultation, messages, a caregiver and a phone.
const seedConnectedCare = async ({ patient, doctor, appointment }) => {
    const caregiver = await createPatient();

    const schedule = await MedicationSchedule.create({
        patientId: patient.profile._id,
        name: "Metformin",
        dosage: "500 mg",
        timesOfDay: ["08:00", "20:00"],
        startDate: "2026-11-01",
        source: { kind: "MANUAL" },
    });
    const dose = await DoseLog.create({
        scheduleId: schedule._id,
        patientId: patient.profile._id,
        scheduledFor: new Date(Date.now() - 3600000),
        status: "TAKEN",
        note: "Felt dizzy after",
    });
    const consultation = await Consultation.create({
        appointmentId: appointment._id,
        patientId: patient.profile._id,
        doctorId: doctor.profile._id,
        doctorNotes: "Video consult, BP controlled",
    });
    const message = await Message.create({
        appointmentId: appointment._id,
        senderUserId: patient.userId,
        senderRole: "PATIENT",
        recipientUserId: doctor.userId,
        body: "Should I continue the aspirin?",
    });
    const link = await CaregiverLink.create({
        patientId: patient.profile._id,
        patientUserId: patient.userId,
        inviteeEmail: caregiver.email,
        caregiverUserId: caregiver.userId,
        scopes: ["VIEW_VITALS"],
        status: "ACTIVE",
    });
    await Device.create({
        userId: patient.userId,
        platform: "android",
        expoPushToken: `ExponentPushToken[${Date.now()}]`,
    });

    return { schedule, dose, consultation, message, link, caregiver };
};

describe("Data export (right to access)", () => {
    it("includes medicines, consultations, messages, family links and devices", async () => {
        const seeded = await seedPatient();
        await seedConnectedCare(seeded);

        const { data } = (
            await request(app).get("/api/privacy/export").set(auth(seeded.patient.token)).expect(200)
        ).body;

        assert.equal(data.medications.schedules[0].name, "Metformin");
        assert.equal(data.medications.doseLogs[0].note, "Felt dizzy after");
        assert.equal(data.consultations.length, 1);
        assert.equal(data.messages[0].body, "Should I continue the aspirin?");
        assert.equal(data.family.caregivers.length, 1);
        assert.equal(data.devices.length, 1);
        assert.equal(data.devices[0].expoPushToken, undefined, "push token withheld");
    });

    it("returns everything held about the patient as a JSON download", async () => {
        const { patient, report } = await seedPatient();

        const response = await request(app)
            .get("/api/privacy/export")
            .set(auth(patient.token))
            .expect(200);

        assert.match(response.headers["content-disposition"], /attachment; filename="arogya-mitra-data-\d{4}-\d{2}-\d{2}\.json"/);
        assert.equal(response.headers["cache-control"], "no-store");

        const data = response.body.data;
        assert.equal(data.account.email, patient.email);
        assert.equal(data.account.password, undefined);
        assert.equal(data.account.tokenVersion, undefined);
        assert.deepEqual(data.profile.allergies, ["Penicillin"], "decrypted");
        assert.equal(data.profile.emergencyContact.phone, "9876500000");
        assert.equal(data.appointments.length, 1);
        assert.equal(data.appointments[0].notes, "Pain when climbing stairs");
        assert.equal(data.prescriptions[0].clinicalNotes, "Review lipids");
        assert.equal(data.reports.length, 1);
        assert.equal(data.reports[0]._id, report._id);
        assert.equal(data.reports[0].storageKey, undefined, "no server paths");
        assert.equal(data.vitals.length, 1);
        assert.equal(data.sharing.grants.length, 1);
        assert.ok(data.sharing.accessLog.length >= 1);
        assert.equal(data.sharing.accessLog[0].ip, undefined, "viewer IPs withheld");
        assert.equal(data.emergencies.length, 1);
        assert.ok(data.notifications.length >= 1);
        assert.ok(data.sessions.length >= 1);
        assert.equal(JSON.stringify(data).includes("enc:v1:"), false, "no ciphertext");

        const logged = await PrivacyRequest.findOne({ type: "EXPORT" });
        assert.equal(logged.status, "COMPLETED");
    });

    it("works for doctors too (their own account data)", async () => {
        const hospital = await createHospital();
        const doctor = await createDoctor(hospital);

        const response = await request(app)
            .get("/api/privacy/export")
            .set(auth(doctor.token))
            .expect(200);

        assert.equal(response.body.data.account.role, "DOCTOR");
        assert.equal(response.body.data.profile, null);
    });

    it("requires sign-in", async () => {
        await request(app).get("/api/privacy/export").expect(401);
    });
});

describe("Erasure (right to erasure)", () => {
    const requestErasure = (patient) =>
        request(app)
            .post("/api/privacy/erasure-request")
            .set(auth(patient.token))
            .send({ reason: "Moving to another provider" });

    it("schedules deletion after a 7-day cooling-off period, once", async () => {
        const patient = await createPatient();

        const response = await requestErasure(patient).expect(201);
        const request_ = response.body.data;

        assert.equal(request_.status, "PENDING");
        const days = (new Date(request_.scheduledFor) - Date.now()) / DAY;
        assert.ok(days > 6.99 && days <= 7, `scheduled in ${days} days`);

        await requestErasure(patient).expect(409);

        const list = await request(app).get("/api/privacy/requests").set(auth(patient.token)).expect(200);
        assert.equal(list.body.data[0].type, "ERASURE");

        assert.ok(outbox.find((m) => m.to === patient.email && m.tag === "erasure-scheduled"));
        assert.ok(await Notification.findOne({ userId: patient.userId, type: "ACCOUNT_DELETION_SCHEDULED" }));

        // Nothing happens during the cooling-off period.
        assert.equal(await processDueErasures(new Date(Date.now() + 6 * DAY)), 0);
        await request(app).get("/api/auth/me").set(auth(patient.token)).expect(200);
    });

    it("can be cancelled during the cooling-off period", async () => {
        const patient = await createPatient();
        const created = (await requestErasure(patient).expect(201)).body.data;

        const cancelled = await request(app)
            .put(`/api/privacy/requests/${created._id}/cancel`)
            .set(auth(patient.token))
            .expect(200);
        assert.equal(cancelled.body.data.status, "CANCELLED");

        await request(app)
            .put(`/api/privacy/requests/${created._id}/cancel`)
            .set(auth(patient.token))
            .expect(404);

        assert.equal(await processDueErasures(new Date(Date.now() + 8 * DAY)), 0);
        await request(app).get("/api/auth/me").set(auth(patient.token)).expect(200);

        // A new request can be made afterwards.
        await requestErasure(patient).expect(201);
    });

    it("can't be cancelled by someone else, and isn't self-service for doctors", async () => {
        const patient = await createPatient();
        const stranger = await createPatient();
        const created = (await requestErasure(patient).expect(201)).body.data;

        await request(app)
            .put(`/api/privacy/requests/${created._id}/cancel`)
            .set(auth(stranger.token))
            .expect(404);

        const hospital = await createHospital();
        const doctor = await createDoctor(hospital);
        await request(app)
            .post("/api/privacy/erasure-request")
            .set(auth(doctor.token))
            .send({})
            .expect(403);
    });

    it("erases personal data, keeps an anonymous clinical record, and revokes sessions", async () => {
        const seeded = await seedPatient();
        const { patient, report, appointment, prescription, emergency } = seeded;
        const filePath = await storedFilePath(report._id);
        assert.ok(fs.existsSync(filePath), "file on disk before erasure");

        const refreshLogin = await request(app)
            .post("/api/auth/login")
            .send({ email: patient.email, password: PASSWORD })
            .expect(200);
        const refreshCookie = refreshLogin.headers["set-cookie"].find((c) => c.startsWith("am_refresh="));

        const created = (await requestErasure(patient).expect(201)).body.data;
        const processed = await processDueErasures(new Date(Date.now() + 7 * DAY + 60000));
        assert.equal(processed, 1);

        // Files and patient-owned data are gone.
        assert.equal(fs.existsSync(filePath), false, "uploaded file deleted");
        assert.equal(await Report.countDocuments({ patientId: patient.profile._id }), 0);
        assert.equal(await Vital.countDocuments({ patientId: patient.profile._id }), 0);
        assert.equal(await AccessGrant.countDocuments({ patientId: patient.profile._id }), 0);
        assert.equal(await Notification.countDocuments({ userId: patient.userId }), 0);
        assert.equal(await Session.countDocuments({ userId: patient.userId }), 0);

        // Identifiers removed from the account and profile.
        const user = await User.findById(patient.userId);
        assert.equal(user.name, "Deleted user");
        assert.notEqual(user.email, patient.email);
        assert.match(user.email, /@deleted\.invalid$/);
        assert.equal(user.phone, undefined);
        assert.equal(user.isActive, false);
        assert.ok(user.deletedAt);

        const profile = await Patient.collection.findOne({ userId: user._id });
        assert.ok(profile, "anonymous stub kept so retained records stay valid");
        for (const field of ["dateOfBirth", "bloodGroup", "allergies", "medicalHistory", "emergencyContact"]) {
            assert.equal(profile[field], undefined, `${field} removed`);
        }

        // Clinical records doctors must keep are retained, without the
        // patient's own free text and with the location coarsened.
        const keptAppointment = await Appointment.findById(appointment._id);
        assert.ok(keptAppointment, "appointment retained");
        assert.equal(keptAppointment.notes, undefined, "patient's note removed");
        assert.equal(keptAppointment.doctorNotes, "ECG normal");
        assert.ok(await Prescription.findById(prescription._id), "prescription retained");
        const keptEmergency = await Emergency.findById(emergency._id);
        assert.deepEqual([...keptEmergency.patientLocation.coordinates], [78.49, 17.39]);
        assert.equal(keptEmergency.description, undefined);
        assert.ok(await AccessLog.countDocuments({ patientId: patient.profile._id }) >= 1, "audit log kept");

        // Signed out everywhere and can't sign back in.
        await request(app).get("/api/auth/me").set(auth(patient.token)).expect(401);
        await request(app).post("/api/auth/refresh").set("Cookie", refreshCookie.split(";")[0]).expect(401);
        await request(app)
            .post("/api/auth/login")
            .send({ email: patient.email, password: PASSWORD })
            .expect(401);

        const done = await PrivacyRequest.findById(created._id);
        assert.equal(done.status, "COMPLETED");
        assert.equal(done.summary.filesDeleted, 1);
        assert.equal(done.summary.appointmentsRetained, 1);
        assert.equal(done.reason, undefined, "free-text reason dropped");
        assert.ok(outbox.find((m) => m.to === patient.email && m.tag === "erasure-completed"));

        // The email can be used for a fresh account.
        await request(app)
            .post("/api/auth/register")
            .send({ name: "Asha", email: patient.email, password: PASSWORD })
            .expect(201);

        // Running the job again is harmless.
        assert.equal(await processDueErasures(new Date(Date.now() + 30 * DAY)), 0);
    });

    it("deletes family links and devices, keeps medicines, consultations and messages de-identified", async () => {
        const seeded = await seedPatient();
        const { schedule, dose, consultation, message, caregiver } = await seedConnectedCare(seeded);

        await requestErasure(seeded.patient).expect(201);
        assert.equal(await processDueErasures(new Date(Date.now() + 8 * DAY)), 1);

        assert.equal(await CaregiverLink.countDocuments({ patientId: seeded.patient.profile._id }), 0);
        assert.equal(await Device.countDocuments({ userId: seeded.patient.userId }), 0);

        const keptSchedule = await MedicationSchedule.findById(schedule._id);
        assert.equal(keptSchedule.active, false, "no more reminders");
        const keptDose = await DoseLog.findById(dose._id);
        assert.ok(keptDose, "dose history retained");
        assert.equal(keptDose.note, undefined, "patient's own note removed");
        assert.equal((await Consultation.findById(consultation._id)).doctorNotes, "Video consult, BP controlled");
        assert.ok(await Message.findById(message._id), "clinical message retained");

        // The caregiver's own account is untouched.
        await request(app).get("/api/auth/me").set(auth(caregiver.token)).expect(200);
    });

    it("is refused while the account manages family members' profiles", async () => {
        const guardian = await createPatient();
        const dependantUser = await User.create({
            name: "Lakshmi",
            email: `dependant-${Date.now()}@managed.arogya.invalid`,
            password: "x".repeat(60),
            isActive: false,
        });
        await Patient.create({ userId: dependantUser._id, managedBy: guardian.userId });

        const response = await requestErasure(guardian);
        assert.equal(response.status, 409);
        assert.match(response.body.message, /family members/);
    });

    it("doctors and hospitals see a deleted user, not the person", async () => {
        const { patient, doctor, appointment } = await seedPatient();

        await requestErasure(patient).expect(201);
        await processDueErasures(new Date(Date.now() + 8 * DAY));

        const list = await request(app)
            .get("/api/appointments/doctor")
            .set(auth(doctor.token))
            .expect(200);

        const items = list.body.data.items || list.body.data;
        const seen = JSON.stringify(items);
        assert.ok(seen.includes(String(appointment._id)), "appointment still listed");
        assert.equal(seen.includes(patient.email), false);
        assert.equal(seen.includes("PATIENT User"), false, "original name gone");
    });
});
