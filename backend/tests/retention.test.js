const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const User = require("../src/modules/auth/auth.model");
const Patient = require("../src/modules/patients/patient.model");
const Appointment = require("../src/modules/appointments/appointment.model");
const Message = require("../src/modules/messages/message.model");
const { AccessLog } = require("../src/modules/consents/consent.model");
const { runRetentionPurge } = require("../src/jobs/retentionPurge");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const DAY = 86400000;
const NOW = new Date("2030-01-01T00:00:00Z");
const daysAgo = (days) => new Date(NOW.getTime() - days * DAY);
const id = () => new mongoose.Types.ObjectId();

const makePatient = async ({ erasedDaysAgo } = {}) => {
    const user = await User.create({
        name: erasedDaysAgo !== undefined ? "Deleted user" : "Active Patient",
        email: `${id()}@example.com`,
        password: "x".repeat(60),
        role: "PATIENT",
        isActive: erasedDaysAgo === undefined,
        deletedAt: erasedDaysAgo !== undefined ? daysAgo(erasedDaysAgo) : null,
    });
    const patient = await Patient.create({ userId: user._id });
    return { user, patient };
};

const visit = (patient, when) =>
    Appointment.create({
        patientId: patient._id,
        doctorId: id(),
        hospitalId: id(),
        appointmentDate: when,
        reason: "Review",
        status: "COMPLETED",
        isSlotHeld: false,
    });

describe("Retention purge", () => {
    it("deletes access-log entries older than one year only", async () => {
        const { patient } = await makePatient();
        const entry = (createdAt) => ({ patientId: patient._id, actorUserId: id(), actorRole: "DOCTOR", createdAt });

        await AccessLog.collection.insertMany([entry(daysAgo(400)), entry(daysAgo(30))]);

        const summary = await runRetentionPurge(NOW);

        assert.equal(summary.accessLogDeleted, 1);
        assert.equal(await AccessLog.countDocuments(), 1);
    });

    it("purges an erased patient's records 3 years after their last visit", async () => {
        const { patient } = await makePatient({ erasedDaysAgo: 1000 });
        const old = await visit(patient, daysAgo(1200));
        await Message.create({
            appointmentId: old._id,
            senderUserId: id(),
            senderRole: "DOCTOR",
            recipientUserId: id(),
            body: "Follow-up advice",
        });

        const summary = await runRetentionPurge(NOW);

        assert.equal(summary.patientsPurged, 1);
        assert.equal(await Appointment.countDocuments(), 0);
        assert.equal(await Message.countDocuments(), 0);
    });

    it("keeps an erased patient's records inside the 3-year window", async () => {
        const { patient } = await makePatient({ erasedDaysAgo: 1200 });
        await visit(patient, daysAgo(1200));
        await visit(patient, daysAgo(200)); // most recent visit sets the clock

        const summary = await runRetentionPurge(NOW);

        assert.equal(summary.patientsPurged, 0);
        assert.equal(await Appointment.countDocuments(), 2);
    });

    it("never touches active patients, however old their records", async () => {
        const { patient } = await makePatient();
        await visit(patient, daysAgo(4000));

        const summary = await runRetentionPurge(NOW);

        assert.equal(summary.patientsPurged, 0);
        assert.equal(await Appointment.countDocuments(), 1);
    });
});
