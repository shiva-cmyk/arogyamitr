const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Appointment = require("../src/modules/appointments/appointment.model");
const Notification = require("../src/modules/notifications/notification.model");
const { runReminderSweep } = require("../src/jobs/appointmentReminders");
const { localDateOf } = require("../src/utils/zonedTime");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const {
    CITY_CENTRE,
    auth,
    createAdmin,
    createPatient,
    createHospital,
    createDoctor,
} = require("./helpers/factory");

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const inbox = (user) =>
    request(app).get("/api/notifications").set(auth(user.token));

const bookTomorrow = async () => {
    const hospital = await createHospital();
    const doctor = await createDoctor(hospital, {
        consultationTimings: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY",
            "FRIDAY", "SATURDAY", "SUNDAY"].map((day) => ({
            day,
            startTime: "10:00",
            endTime: "11:00",
        })),
    });
    const patient = await createPatient();
    const date = localDateOf(new Date(Date.now() + 86400000), "Asia/Kolkata");
    const [slot] = (
        await request(app).get(
            `/api/doctors/${doctor.profile._id}/slots?date=${date}`
        )
    ).body.data.slots;

    const appointment = (
        await request(app)
            .post("/api/appointments")
            .set(auth(patient.token))
            .send({
                doctorId: doctor.profile._id,
                hospitalId: hospital.profile._id,
                appointmentDate: slot.startAt,
                reason: "Review",
            })
    ).body.data;

    return { hospital, doctor, patient, appointment };
};

describe("Notifications", () => {
    it("tells the doctor about a request and the patient about confirmation", async () => {
        const { doctor, patient, appointment } = await bookTomorrow();

        const doctorInbox = await inbox(doctor);
        assert.equal(doctorInbox.body.data.items[0].type, "APPOINTMENT_REQUESTED");
        assert.equal(doctorInbox.body.data.unreadCount, 1);

        await request(app)
            .put(`/api/appointments/${appointment._id}/status`)
            .set(auth(doctor.token))
            .send({ status: "CONFIRMED" })
            .expect(200);

        const patientInbox = await inbox(patient);
        assert.equal(patientInbox.body.data.items[0].type, "APPOINTMENT_CONFIRMED");
    });

    it("marks notifications read, only the user's own", async () => {
        const { doctor, patient } = await bookTomorrow();
        const [note] = (await inbox(doctor)).body.data.items;

        const stranger = await request(app)
            .put(`/api/notifications/${note._id}/read`)
            .set(auth(patient.token));
        assert.equal(stranger.status, 404);

        await request(app)
            .put(`/api/notifications/${note._id}/read`)
            .set(auth(doctor.token))
            .expect(200);

        assert.equal((await inbox(doctor)).body.data.unreadCount, 0);
    });

    it("alerts the hospital (critical) and tells the patient to call 108 when nobody is left", async () => {
        const hospital = await createHospital();
        const patient = await createPatient();

        const sos = (
            await request(app)
                .post("/api/emergencies")
                .set(auth(patient.token))
                .send({
                    patientLocation: { type: "Point", coordinates: CITY_CENTRE },
                })
        ).body.data;

        const [incoming] = (await inbox(hospital)).body.data.items;
        assert.equal(incoming.type, "EMERGENCY_INCOMING");
        assert.equal(incoming.priority, "CRITICAL");

        await request(app)
            .put(`/api/emergencies/${sos._id}/respond`)
            .set(auth(hospital.token))
            .send({ action: "REJECT" })
            .expect(200);

        const [fallback] = (await inbox(patient)).body.data.items;
        assert.equal(fallback.type, "EMERGENCY_NO_HOSPITAL");
        assert.deepEqual(fallback.data.call, ["108", "112"]);
    });

    it("notifies a hospital when it is verified", async () => {
        const admin = await createAdmin();
        const hospital = await createHospital({ verified: false });

        await request(app)
            .put(`/api/admin/hospitals/${hospital.profile._id}/verification`)
            .set(auth(admin.token))
            .send({ approved: true })
            .expect(200);

        const [note] = (await inbox(hospital)).body.data.items;
        assert.equal(note.type, "HOSPITAL_VERIFIED");
    });
});

describe("Appointment reminders", () => {
    it("sends the 24h and 1h reminders once each, only for confirmed appointments", async () => {
        const { doctor, patient, appointment } = await bookTomorrow();
        const startsAt = new Date(appointment.appointmentDate);

        // Pending appointments get no reminder.
        assert.equal(
            await runReminderSweep(new Date(startsAt.getTime() - 3600000 * 20)),
            0
        );

        await request(app)
            .put(`/api/appointments/${appointment._id}/status`)
            .set(auth(doctor.token))
            .send({ status: "CONFIRMED" })
            .expect(200);

        const dayBefore = new Date(startsAt.getTime() - 3600000 * 20);
        assert.equal(await runReminderSweep(dayBefore), 1);
        assert.equal(await runReminderSweep(dayBefore), 0);

        const hourBefore = new Date(startsAt.getTime() - 30 * 60000);
        assert.equal(await runReminderSweep(hourBefore), 1);

        const types = (
            await Notification.find({ type: /^REMINDER/ }).sort({ createdAt: 1 })
        ).map((n) => n.type);
        assert.deepEqual(types, ["REMINDER_24H", "REMINDER_1H"]);

        const stored = await Appointment.findById(appointment._id);
        assert.ok(stored.reminder24hSentAt && stored.reminder1hSentAt);
        assert.ok(patient.userId);
    });
});
