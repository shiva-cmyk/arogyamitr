const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Appointment = require("../src/modules/appointments/appointment.model");
const Notification = require("../src/modules/notifications/notification.model");
const { AccessLog } = require("../src/modules/consents/consent.model");
const { MedicationSchedule, DoseLog } = require("../src/modules/medications/medication.model");
const { parseFrequency, parseDuration } = require("../src/modules/medications/medication.parsing");
const { runMedicationSweep } = require("../src/jobs/medicationReminders");
const { zonedToUtc, localDateOf } = require("../src/utils/zonedTime");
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

const IST = "Asia/Kolkata";
const at = (date, time) => zonedToUtc(date, time, IST);
const todayIst = () => localDateOf(new Date(), IST);

const addManual = (patient, body) =>
    request(app).post("/api/medications").set(auth(patient.token)).send(body);

// A doctor, a completed consultation and a prescription for the patient.
const prescribe = async (medicines, { patient } = {}) => {
    const hospital = await createHospital();
    const doctor = await createDoctor(hospital);
    patient ||= await createPatient();

    const appointment = await Appointment.create({
        patientId: patient.profile._id,
        doctorId: doctor.profile._id,
        hospitalId: hospital.profile._id,
        appointmentDate: new Date(Date.now() - 86400000),
        reason: "Review",
        status: "COMPLETED",
    });

    const response = await request(app)
        .post("/api/prescriptions")
        .set(auth(doctor.token))
        .send({
            appointmentId: String(appointment._id),
            patientId: patient.profile._id,
            hospitalId: hospital.profile._id,
            diagnosis: "Hypertension",
            medicines,
        })
        .expect(201);

    return { hospital, doctor, patient, prescription: response.body.data };
};

const medicine = (name, frequency, duration) => ({ name, dosage: "1 tab", frequency, duration });

describe("Frequency and duration parsing", () => {
    const frequencies = [
        ["Once daily", "OD", ["09:00"]],
        ["OD", "OD", ["09:00"]],
        ["1 tab daily after breakfast", "OD", ["09:00"]],
        ["Twice daily", "BD", ["09:00", "21:00"]],
        ["BD", "BD", ["09:00", "21:00"]],
        ["b.i.d.", "BD", ["09:00", "21:00"]],
        ["1-0-1", "BD", ["09:00", "21:00"]],
        ["1 - 0 - 1 after food", "BD", ["09:00", "21:00"]],
        ["Thrice daily", "TDS", ["08:00", "14:00", "20:00"]],
        ["TDS", "TDS", ["08:00", "14:00", "20:00"]],
        ["1-1-1", "TDS", ["08:00", "14:00", "20:00"]],
        ["Three times a day", "TDS", ["08:00", "14:00", "20:00"]],
        ["Four times a day", "QID", ["08:00", "12:00", "16:00", "20:00"]],
        ["QID", "QID", ["08:00", "12:00", "16:00", "20:00"]],
        ["At night", "HS", ["21:30"]],
        ["HS", "HS", ["21:30"]],
        ["Once at bedtime", "HS", ["21:30"]],
        ["0-0-1", "SLOTS", ["21:00"]],
        ["1-0-0", "SLOTS", ["09:00"]],
        ["Every 8 hours", "Q8H", ["06:00", "14:00", "22:00"]],
        ["q6h", "Q6H", ["00:00", "06:00", "12:00", "18:00"]],
        ["12 hourly", "Q12H", ["09:00", "21:00"]],
    ];

    for (const [text, code, times] of frequencies) {
        it(`reads "${text}" as ${code}`, () => {
            const parsed = parseFrequency(text);
            assert.equal(parsed.code, code);
            assert.deepEqual(parsed.timesOfDay, times);
            assert.equal(parsed.recognized, true);
            assert.equal(parsed.asNeeded, false);
        });
    }

    for (const text of ["SOS", "As needed", "PRN for pain", "when required"]) {
        it(`treats "${text}" as as-needed with no schedule`, () => {
            const parsed = parseFrequency(text);
            assert.equal(parsed.asNeeded, true);
            assert.deepEqual(parsed.timesOfDay, []);
        });
    }

    it("falls back to once daily and flags anything it can't read", () => {
        for (const text of ["", "as advised", "every 7 hours", "0-0-0"]) {
            const parsed = parseFrequency(text);
            assert.equal(parsed.recognized, false, text);
            assert.deepEqual(parsed.timesOfDay, ["09:00"]);
        }
    });

    const durations = [
        ["5 days", 5],
        ["30 days", 30],
        ["2 weeks", 14],
        ["1 week", 7],
        ["1 month", 30],
        ["3 months", 90],
        ["10d", 10],
        ["x 7 days", 7],
        ["one week", 7],
    ];

    for (const [text, days] of durations) {
        it(`reads duration "${text}" as ${days} days`, () => {
            assert.deepEqual(parseDuration(text), { days, openEnded: false, recognized: true });
        });
    }

    it("keeps long-term medicines open-ended", () => {
        assert.deepEqual(parseDuration("Continue"), { days: null, openEnded: true, recognized: true });
        assert.deepEqual(parseDuration("long term"), { days: null, openEnded: true, recognized: true });
    });

    it("defaults unknown durations to 30 days, flagged", () => {
        for (const text of ["till review", "", "500 days"]) {
            assert.deepEqual(parseDuration(text), { days: 30, openEnded: false, recognized: false }, text);
        }
    });
});

describe("Schedules from prescriptions", () => {
    it("creates one schedule per timed medicine and skips SOS ones", async () => {
        const { patient } = await prescribe([
            medicine("Amlodipine", "Twice daily", "5 days"),
            medicine("Paracetamol", "SOS", "5 days"),
            medicine("Metformin", "1-1-1", "2 weeks"),
            medicine("Vitamin D", "as advised", "till review"),
        ]);

        const response = await request(app).get("/api/medications").set(auth(patient.token)).expect(200);
        const byName = Object.fromEntries(response.body.data.schedules.map((s) => [s.name, s]));
        const start = todayIst();

        assert.deepEqual(Object.keys(byName).sort(), ["Amlodipine", "Metformin", "Vitamin D"]);

        assert.deepEqual(byName.Amlodipine.timesOfDay, ["09:00", "21:00"]);
        assert.equal(byName.Amlodipine.startDate, start);
        assert.equal(
            byName.Amlodipine.endDate,
            localDateOf(new Date(at(start, "12:00").getTime() + 4 * 86400000), IST)
        );
        assert.equal(byName.Amlodipine.source.kind, "PRESCRIPTION");
        assert.equal(byName.Amlodipine.source.medicineIndex, 0);
        assert.equal(byName.Amlodipine.needsReview, false);

        assert.deepEqual(byName.Metformin.timesOfDay, ["08:00", "14:00", "20:00"]);
        assert.equal(byName.Metformin.source.medicineIndex, 2);

        assert.deepEqual(byName["Vitamin D"].timesOfDay, ["09:00"]);
        assert.equal(byName["Vitamin D"].needsReview, true);
    });

    it("deactivates the schedules when the doctor cancels the prescription", async () => {
        const { patient, doctor, prescription } = await prescribe([medicine("Amlodipine", "OD", "30 days")]);

        await request(app)
            .put(`/api/prescriptions/${prescription._id}/status`)
            .set(auth(doctor.token))
            .send({ status: "CANCELLED" })
            .expect(200);

        const [schedule] = (await request(app).get("/api/medications").set(auth(patient.token))).body.data.schedules;

        assert.equal(schedule.active, false);
        assert.equal(schedule.status, "PRESCRIPTION_CANCELLED");

        const resume = await request(app)
            .put(`/api/medications/${schedule._id}`)
            .set(auth(patient.token))
            .send({ active: true });

        assert.equal(resume.status, 409);
    });

    it("keeps the doctor's name and dose but lets the patient change times, pause and delete", async () => {
        const { patient } = await prescribe([medicine("Amlodipine", "OD", "30 days")]);
        const [schedule] = (await request(app).get("/api/medications").set(auth(patient.token))).body.data.schedules;
        const put = (body) =>
            request(app).put(`/api/medications/${schedule._id}`).set(auth(patient.token)).send(body);

        assert.equal((await put({ name: "Something else" })).status, 400);
        assert.equal((await put({ timesOfDay: ["25:00"] })).status, 400);

        const moved = await put({ timesOfDay: ["20:00", "07:30"] });
        assert.equal(moved.status, 200);
        assert.deepEqual(moved.body.data.timesOfDay, ["07:30", "20:00"]);

        const paused = await put({ active: false });
        assert.equal(paused.body.data.status, "PAUSED");

        const resumed = await put({ active: true });
        assert.equal(resumed.body.data.status, "ACTIVE");

        await request(app).delete(`/api/medications/${schedule._id}`).set(auth(patient.token)).expect(200);
        const after = await request(app).get("/api/medications").set(auth(patient.token));
        assert.equal(after.body.data.schedules.length, 0);
    });

    it("lets patients add their own medicines, validating input", async () => {
        const patient = await createPatient();

        const bad = await addManual(patient, { name: "X", timesOfDay: ["8am"] });
        assert.equal(bad.status, 400);
        assert.ok(bad.body.errors.name);
        assert.ok(bad.body.errors.timesOfDay);

        const asNeeded = await addManual(patient, { name: "Antacid", frequency: "SOS" });
        assert.equal(asNeeded.status, 400);

        const ok = await addManual(patient, { name: "Vitamin B12", dosage: "1 tab", frequency: "BD", endDate: "2099-01-01" });
        assert.equal(ok.status, 201);
        assert.deepEqual(ok.body.data.timesOfDay, ["09:00", "21:00"]);
        assert.equal(ok.body.data.source.kind, "MANUAL");
    });

    it("never lets one patient touch another's medicines", async () => {
        const owner = await createPatient();
        const other = await createPatient();
        const created = await addManual(owner, { name: "Aspirin", timesOfDay: ["09:00"] });

        const response = await request(app)
            .put(`/api/medications/${created.body.data._id}`)
            .set(auth(other.token))
            .send({ active: false });

        assert.equal(response.status, 404);
    });
});

describe("Dose reminders", () => {
    const DAY = "2026-01-10";

    // A schedule whose doses count from the start of DAY (in IST).
    const scheduleOn = async (patient, timesOfDay) => {
        const created = await addManual(patient, { name: "Telmisartan", dosage: "40 mg", timesOfDay, startDate: DAY });
        await MedicationSchedule.updateOne({ _id: created.body.data._id }, { $set: { effectiveFrom: at(DAY, "00:00") } });
        return created.body.data;
    };

    const reminders = (patient) => Notification.countDocuments({ userId: patient.userId, type: "MEDICATION_REMINDER" });

    it("sends each due dose's reminder exactly once, even with parallel sweeps", async () => {
        const patient = await createPatient();
        const schedule = await scheduleOn(patient, ["08:00", "20:00"]);

        // Before the first dose: nothing.
        assert.equal((await runMedicationSweep(at(DAY, "07:59"))).reminded, 0);

        const runs = await Promise.all([
            runMedicationSweep(at(DAY, "08:01")),
            runMedicationSweep(at(DAY, "08:01")),
            runMedicationSweep(at(DAY, "08:02")),
        ]);

        assert.equal(runs.reduce((sum, run) => sum + run.reminded, 0), 1);
        assert.equal(await reminders(patient), 1);

        const log = await DoseLog.findOne({ scheduleId: schedule._id });
        assert.equal(log.status, "PENDING");
        assert.equal(log.scheduledFor.toISOString(), at(DAY, "08:00").toISOString());

        await runMedicationSweep(at(DAY, "20:00"));
        assert.equal(await reminders(patient), 2);
    });

    it("marks doses missed two hours after they were due", async () => {
        const patient = await createPatient();
        const schedule = await scheduleOn(patient, ["08:00"]);

        await runMedicationSweep(at(DAY, "08:05"));
        assert.equal((await runMedicationSweep(at(DAY, "09:59"))).missed, 0);

        const result = await runMedicationSweep(at(DAY, "10:01"));
        assert.equal(result.missed, 1);

        const log = await DoseLog.findOne({ scheduleId: schedule._id });
        assert.equal(log.status, "MISSED");
    });

    it("records doses it first sees after the grace window as missed, without a reminder", async () => {
        const patient = await createPatient();
        await scheduleOn(patient, ["08:00"]);

        const result = await runMedicationSweep(at(DAY, "13:00"));

        assert.deepEqual(result, { reminded: 0, missed: 1 });
        assert.equal(await reminders(patient), 0);
    });

    it("doesn't remind about a dose already taken, or about paused medicines", async () => {
        const patient = await createPatient();
        const taken = await scheduleOn(patient, ["08:00"]);
        const paused = await scheduleOn(patient, ["08:00"]);

        await DoseLog.create({
            scheduleId: taken._id,
            patientId: patient.profile._id,
            scheduledFor: at(DAY, "08:00"),
            status: "TAKEN",
            takenAt: at(DAY, "07:55"),
        });
        await MedicationSchedule.updateOne({ _id: paused._id }, { $set: { active: false, inactiveReason: "PAUSED" } });

        const result = await runMedicationSweep(at(DAY, "08:01"));

        assert.equal(result.reminded, 0);
        assert.equal(await runMedicationSweep(at(DAY, "11:00")).then((r) => r.missed), 0);
    });

    it("ignores doses before a medicine was added", async () => {
        const patient = await createPatient();
        const created = await addManual(patient, { name: "Telmisartan", timesOfDay: ["08:00"], startDate: DAY });
        await MedicationSchedule.updateOne({ _id: created.body.data._id }, { $set: { effectiveFrom: at(DAY, "09:00") } });

        assert.deepEqual(await runMedicationSweep(at(DAY, "12:00")), { reminded: 0, missed: 0 });
    });
});

describe("Recording doses and adherence", () => {
    // A medicine with a dose at the current minute (IST), effective from
    // earlier today, so the dose shows as due right now.
    const dueNow = async (patient) => {
        const now = new Date();
        const time = new Intl.DateTimeFormat("en-GB", { timeZone: IST, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
        const created = await addManual(patient, { name: "Atorvastatin", timesOfDay: [time] });
        await MedicationSchedule.updateOne(
            { _id: created.body.data._id },
            { $set: { effectiveFrom: new Date(now.getTime() - 120000) } }
        );
        return { schedule: created.body.data, scheduledFor: at(todayIst(), time) };
    };

    it("marks a dose taken and shows it in today's list", async () => {
        const patient = await createPatient();
        const { schedule, scheduledFor } = await dueNow(patient);

        const before = (await request(app).get("/api/medications").set(auth(patient.token))).body.data;
        const dose = before.today.find((d) => d.scheduleId === schedule._id);
        assert.equal(dose.status, "DUE");
        assert.equal(dose.scheduledFor, scheduledFor.toISOString());

        const logged = await request(app)
            .post("/api/medications/doses")
            .set(auth(patient.token))
            .send({ scheduleId: schedule._id, scheduledFor: dose.scheduledFor, status: "TAKEN", note: "with water" })
            .expect(200);
        assert.equal(logged.body.data.status, "TAKEN");
        assert.ok(logged.body.data.takenAt);

        // Changing one's mind updates the same dose.
        await request(app)
            .post("/api/medications/doses")
            .set(auth(patient.token))
            .send({ scheduleId: schedule._id, scheduledFor: dose.scheduledFor, status: "SKIPPED" })
            .expect(200);

        const after = (await request(app).get("/api/medications").set(auth(patient.token))).body.data;
        assert.equal(after.today.find((d) => d.scheduleId === schedule._id).status, "SKIPPED");
        assert.equal(await DoseLog.countDocuments({ scheduleId: schedule._id }), 1);
    });

    it("rejects times that aren't one of the medicine's doses", async () => {
        const patient = await createPatient();
        const { schedule, scheduledFor } = await dueNow(patient);

        const send = (body) => request(app).post("/api/medications/doses").set(auth(patient.token)).send(body);

        assert.equal((await send({ scheduleId: schedule._id, scheduledFor: new Date(scheduledFor.getTime() + 60000), status: "TAKEN" })).status, 400);
        assert.equal((await send({ scheduleId: schedule._id, scheduledFor, status: "MISSED" })).status, 400);
        assert.equal((await send({ scheduleId: schedule._id, scheduledFor: new Date(Date.now() - 10 * 86400000), status: "TAKEN" })).status, 400);
    });

    it("computes adherence per medicine and overall from due doses", async () => {
        const patient = await createPatient();
        const a = (await addManual(patient, { name: "Amlodipine", timesOfDay: ["09:00"] })).body.data;
        const b = (await addManual(patient, { name: "Metformin", timesOfDay: ["09:00"] })).body.data;
        const daysAgo = (n) => new Date(Date.now() - n * 86400000);
        const log = (schedule, n, status) =>
            DoseLog.create({ scheduleId: schedule._id, patientId: patient.profile._id, scheduledFor: daysAgo(n), status });

        await Promise.all([
            log(a, 1, "TAKEN"),
            log(a, 2, "TAKEN"),
            log(a, 3, "TAKEN"),
            log(a, 4, "SKIPPED"),
            log(a, 5, "MISSED"),
            log(b, 1, "TAKEN"),
            log(b, 2, "MISSED"),
            // Waiting for an answer: not due yet.
            log(b, 0.01, "PENDING"),
            // Outside a 7-day window.
            log(b, 20, "MISSED"),
        ]);

        const response = await request(app)
            .get("/api/medications/adherence?days=7")
            .set(auth(patient.token))
            .expect(200);
        const { overall, medicines, daily } = response.body.data;

        assert.deepEqual(
            { taken: overall.taken, skipped: overall.skipped, missed: overall.missed, due: overall.due, percent: overall.percent },
            { taken: 4, skipped: 1, missed: 2, due: 7, percent: 57.1 }
        );
        assert.deepEqual(
            medicines.map((m) => [m.name, m.due, m.percent]),
            [["Amlodipine", 5, 60], ["Metformin", 2, 50]]
        );
        assert.equal(daily.reduce((sum, d) => sum + d.due, 0), 7);

        const month = (await request(app).get("/api/medications/adherence").set(auth(patient.token))).body.data;
        assert.equal(month.overall.due, 8);
    });
});

describe("Doctor view of adherence", () => {
    const grant = (patient, doctor, scopes) =>
        request(app)
            .post("/api/consents")
            .set(auth(patient.token))
            .send({ doctorId: doctor.profile._id, scopes })
            .expect(201);

    it("needs the patient's PRESCRIPTIONS consent and logs every read", async () => {
        const { patient, doctor } = await prescribe([medicine("Amlodipine", "OD", "30 days")]);
        const read = () =>
            request(app).get(`/api/doctors/patients/${patient.profile._id}/adherence`).set(auth(doctor.token));

        assert.equal((await read()).status, 403);

        await grant(patient, doctor, ["VITALS"]);
        assert.equal((await read()).status, 403);

        await grant(patient, doctor, ["PRESCRIPTIONS"]);
        const response = await read();
        assert.equal(response.status, 200);
        assert.equal(response.body.data.schedules.length, 1);
        assert.ok(response.body.data.overall);

        const logs = await AccessLog.find({ patientId: patient.profile._id, action: "VIEW_ADHERENCE" });
        assert.equal(logs.length, 1);
        assert.equal(logs[0].actorRole, "DOCTOR");
        assert.deepEqual(logs[0].scopes, ["PRESCRIPTIONS"]);
    });

    it("is not available to patients", async () => {
        const patient = await createPatient();
        const response = await request(app)
            .get(`/api/doctors/patients/${patient.profile._id}/adherence`)
            .set(auth(patient.token));
        assert.equal(response.status, 403);
    });
});
