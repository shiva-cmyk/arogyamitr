const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Consultation = require("../src/modules/consultations/consultation.model");
const Prescription = require("../src/modules/prescriptions/prescription.model");
const { drugListErrors } = require("../src/modules/consultations/telemedicine.rules");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const { auth, createDoctor } = require("./helpers/factory");
const { MINUTE, createAppointmentAt, createVideoCast } = require("./helpers/appointments");

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const medicine = (drugList) => ({
    name: "Test medicine",
    dosage: "1 tab",
    frequency: "Once daily",
    duration: "7 days",
    ...(drugList && { drugList }),
});

const prescribe = (cast, appointment, medicines) =>
    request(app)
        .post("/api/prescriptions")
        .set(auth(cast.doctor.token))
        .send({
            appointmentId: String(appointment._id),
            patientId: cast.patient.profile._id,
            hospitalId: cast.hospital.profile._id,
            diagnosis: "Essential hypertension",
            medicines,
        });

// A completed VIDEO appointment, optionally a follow-up (an earlier
// completed appointment with the same doctor) and optionally with a call
// that actually took place (both sides joined).
const scenario = async ({ followUp, videoHappened, mode = "VIDEO" }) => {
    const cast = await createVideoCast();

    if (followUp) {
        await createAppointmentAt(cast, -30 * 24 * 60, {
            status: "COMPLETED",
            mode: "IN_PERSON",
            completedAt: new Date(Date.now() - 30 * 86400000),
        });
    }

    const appointment = await createAppointmentAt(cast, -30, {
        status: "COMPLETED",
        mode,
        completedAt: new Date(),
    });

    if (videoHappened) {
        const start = new Date(Date.now() - 25 * MINUTE);
        await Consultation.create({
            appointmentId: appointment._id,
            patientId: appointment.patientId,
            doctorId: appointment.doctorId,
            patientJoinedAt: start,
            doctorJoinedAt: start,
            startedAt: start,
            endedAt: new Date(Date.now() - 10 * MINUTE),
            durationSeconds: 900,
        });
    }

    return { cast, appointment };
};

// The full guideline table for teleconsultations.
//   list × first/follow-up × call happened or not -> allowed?
const TABLE = [
    // List O: any teleconsultation.
    { list: "O", followUp: false, videoHappened: false, allowed: true },
    { list: "O", followUp: false, videoHappened: true, allowed: true },
    { list: "O", followUp: true, videoHappened: false, allowed: true },
    { list: "O", followUp: true, videoHappened: true, allowed: true },
    // List A: only once the video consultation actually took place.
    { list: "A", followUp: false, videoHappened: false, allowed: false },
    { list: "A", followUp: false, videoHappened: true, allowed: true },
    { list: "A", followUp: true, videoHappened: false, allowed: false },
    { list: "A", followUp: true, videoHappened: true, allowed: true },
    // List B: follow-ups only, and only if the consultation took place.
    { list: "B", followUp: false, videoHappened: false, allowed: false },
    { list: "B", followUp: false, videoHappened: true, allowed: false },
    { list: "B", followUp: true, videoHappened: false, allowed: false },
    { list: "B", followUp: true, videoHappened: true, allowed: true },
    // Prohibited: never via teleconsultation.
    { list: "PROHIBITED", followUp: false, videoHappened: false, allowed: false },
    { list: "PROHIBITED", followUp: false, videoHappened: true, allowed: false },
    { list: "PROHIBITED", followUp: true, videoHappened: false, allowed: false },
    { list: "PROHIBITED", followUp: true, videoHappened: true, allowed: false },
];

describe("Telemedicine prescribing guardrails (video appointments)", () => {
    for (const row of TABLE) {
        const label = `List ${row.list}, ${row.followUp ? "follow-up" : "first consult"}, call ${row.videoHappened ? "happened" : "did not happen"} -> ${row.allowed ? "allowed" : "refused"}`;

        it(label, async () => {
            const { cast, appointment } = await scenario(row);

            const response = await prescribe(cast, appointment, [medicine("O"), medicine(row.list)]);

            if (row.allowed) {
                assert.equal(response.status, 201, JSON.stringify(response.body));
                assert.deepEqual(
                    response.body.data.medicines.map((m) => m.drugList),
                    ["O", row.list]
                );
            } else {
                assert.equal(response.status, 400, JSON.stringify(response.body));
                // The error points at the offending medicine only.
                assert.deepEqual(Object.keys(response.body.errors), ["medicines[1].drugList"]);
                assert.equal(await Prescription.countDocuments(), 0);
            }
        });
    }

    it("treats a medicine without a drug list as List O", async () => {
        const { cast, appointment } = await scenario({ followUp: false, videoHappened: false });

        const response = await prescribe(cast, appointment, [medicine()]);

        assert.equal(response.status, 201);
        assert.equal(response.body.data.medicines[0].drugList, "O");
    });

    it("reports every offending medicine with a clear message", async () => {
        const { cast, appointment } = await scenario({ followUp: false, videoHappened: false });

        const response = await prescribe(cast, appointment, [
            medicine("PROHIBITED"),
            medicine("O"),
            medicine("A"),
            medicine("B"),
        ]);

        assert.equal(response.status, 400);
        assert.match(response.body.errors["medicines[0].drugList"], /Prohibited/);
        assert.match(response.body.errors["medicines[2].drugList"], /video consultation/);
        assert.match(response.body.errors["medicines[3].drugList"], /follow-up/);
        assert.equal(response.body.errors["medicines[1].drugList"], undefined);
    });

    it("does not count another doctor's or a later appointment as making this a follow-up", async () => {
        const { cast, appointment } = await scenario({ followUp: false, videoHappened: true });
        const otherDoctor = await createDoctor(cast.hospital);

        // Earlier, but with a different doctor.
        await createAppointmentAt({ ...cast, doctor: otherDoctor }, -60 * 24 * 60, {
            status: "COMPLETED",
            mode: "IN_PERSON",
        });
        // Same doctor, but after this consultation.
        await createAppointmentAt(cast, 24 * 60, { status: "COMPLETED", mode: "IN_PERSON" });
        // Same doctor and earlier, but cancelled.
        await createAppointmentAt(cast, -10 * 24 * 60, { status: "CANCELLED", mode: "IN_PERSON" });

        const response = await prescribe(cast, appointment, [medicine("B")]);
        assert.equal(response.status, 400);
        assert.match(response.body.errors["medicines[0].drugList"], /follow-up/);
    });

    it("rule function: every refusal names the reason", () => {
        assert.deepEqual(
            Object.keys(drugListErrors(
                [medicine("O"), medicine("A"), medicine("B"), medicine("PROHIBITED")],
                { videoHappened: true, isFollowUp: true }
            )),
            ["medicines[3].drugList"]
        );
    });

    it("does not count a call where only one side joined", async () => {
        const { cast, appointment } = await scenario({ followUp: false, videoHappened: false });
        await Consultation.create({
            appointmentId: appointment._id,
            patientId: appointment.patientId,
            doctorId: appointment.doctorId,
            doctorJoinedAt: new Date(),
        });

        const response = await prescribe(cast, appointment, [medicine("A")]);
        assert.equal(response.status, 400);
    });

    it("rejects an unknown drug list", async () => {
        const { cast, appointment } = await scenario({ followUp: false, videoHappened: true });

        const response = await prescribe(cast, appointment, [medicine("C")]);

        assert.equal(response.status, 400);
        assert.ok(response.body.errors["medicines[0].drugList"]);
    });
});

describe("In-person appointments are unaffected", () => {
    for (const list of ["A", "B", "PROHIBITED"]) {
        it(`allows List ${list} after an in-person consultation`, async () => {
            const { cast, appointment } = await scenario({
                followUp: false,
                videoHappened: false,
                mode: "IN_PERSON",
            });

            const response = await prescribe(cast, appointment, [medicine(list)]);
            assert.equal(response.status, 201, JSON.stringify(response.body));
        });
    }
});
