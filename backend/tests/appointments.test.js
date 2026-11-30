const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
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

const EVERY_DAY = [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
    "SUNDAY",
].map((day) => ({ day, startTime: "09:00", endTime: "12:00" }));

const tomorrowInIndia = () =>
    localDateOf(new Date(Date.now() + 86400000), "Asia/Kolkata");

const setUp = async () => {
    const hospital = await createHospital();
    const doctor = await createDoctor(hospital, {
        consultationTimings: EVERY_DAY,
        slotDurationMinutes: 30,
    });
    const patient = await createPatient();

    return { hospital, doctor, patient };
};

const slotsFor = (doctor, date) =>
    request(app).get(`/api/doctors/${doctor.profile._id}/slots?date=${date}`);

const book = (patient, doctor, hospital, appointmentDate) =>
    request(app)
        .post("/api/appointments")
        .set(auth(patient.token))
        .send({
            doctorId: doctor.profile._id,
            hospitalId: hospital.profile._id,
            appointmentDate,
            reason: "Follow-up",
        });

describe("Time zone conversion", () => {
    it("converts IST wall-clock time to UTC", () => {
        assert.equal(
            zonedToUtc("2026-11-05", "09:30", "Asia/Kolkata").toISOString(),
            "2026-11-05T04:00:00.000Z"
        );
    });

    it("handles daylight-saving zones", () => {
        // 8 Mar 2026: US clocks spring forward at 02:00 local.
        assert.equal(
            zonedToUtc("2026-03-08", "09:00", "America/New_York").toISOString(),
            "2026-03-08T13:00:00.000Z"
        );
        assert.equal(
            zonedToUtc("2026-03-07", "09:00", "America/New_York").toISOString(),
            "2026-03-07T14:00:00.000Z"
        );
    });
});

describe("Slots and booking", () => {
    it("lists the doctor's slots for a day in UTC", async () => {
        const { doctor } = await setUp();
        const date = tomorrowInIndia();

        const response = await slotsFor(doctor, date);

        assert.equal(response.status, 200);
        assert.equal(response.body.data.slots.length, 6);
        assert.equal(
            response.body.data.slots[0].startAt,
            zonedToUtc(date, "09:00", "Asia/Kolkata").toISOString()
        );
    });

    it("rejects a bad date format", async () => {
        const { doctor } = await setUp();

        const response = await slotsFor(doctor, "05-11-2026");

        assert.equal(response.status, 400);
    });

    it("books a slot and removes it from availability", async () => {
        const { hospital, doctor, patient } = await setUp();
        const date = tomorrowInIndia();
        const [first] = (await slotsFor(doctor, date)).body.data.slots;

        const booked = await book(patient, doctor, hospital, first.startAt);
        assert.equal(booked.status, 201);

        const after = (await slotsFor(doctor, date)).body.data.slots;
        assert.equal(after.length, 5);
        assert.ok(!after.some((slot) => slot.startAt === first.startAt));
    });

    it("rejects times that are not one of the doctor's slots", async () => {
        const { hospital, doctor, patient } = await setUp();
        const offSlot = zonedToUtc(tomorrowInIndia(), "09:10", "Asia/Kolkata");

        const response = await book(
            patient,
            doctor,
            hospital,
            offSlot.toISOString()
        );

        assert.equal(response.status, 400);
        assert.match(response.body.message, /available slots/);
    });

    it("lets exactly one of two simultaneous bookings win", async () => {
        const { hospital, doctor, patient } = await setUp();
        const other = await createPatient();
        const [slot] = (await slotsFor(doctor, tomorrowInIndia())).body.data
            .slots;

        const results = await Promise.all([
            book(patient, doctor, hospital, slot.startAt),
            book(other, doctor, hospital, slot.startAt),
        ]);

        const statuses = results.map((r) => r.status).sort();
        assert.deepEqual(statuses, [201, 409]);
    });

    it("frees the slot when the patient cancels", async () => {
        const { hospital, doctor, patient } = await setUp();
        const date = tomorrowInIndia();
        const [slot] = (await slotsFor(doctor, date)).body.data.slots;

        const booked = await book(patient, doctor, hospital, slot.startAt);

        await request(app)
            .put(`/api/appointments/${booked.body.data._id}/status`)
            .set(auth(patient.token))
            .send({ status: "CANCELLED", cancellationReason: "Travelling" })
            .expect(200);

        const rebooked = await book(
            await createPatient(),
            doctor,
            hospital,
            slot.startAt
        );

        assert.equal(rebooked.status, 201);
    });
});
