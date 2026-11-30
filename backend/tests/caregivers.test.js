const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Notification = require("../src/modules/notifications/notification.model");
const Emergency = require("../src/modules/emergencies/emergency.model");
const User = require("../src/modules/auth/auth.model");
const Patient = require("../src/modules/patients/patient.model");
const { AccessLog } = require("../src/modules/consents/consent.model");
const { CaregiverLink } = require("../src/modules/caregivers/caregiver.model");
const { MedicationSchedule } = require("../src/modules/medications/medication.model");
const { runMedicationSweep } = require("../src/jobs/medicationReminders");
const { zonedToUtc, localDateOf } = require("../src/utils/zonedTime");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const {
    PASSWORD,
    CITY_CENTRE,
    auth,
    unique,
    createPatient,
    createHospital,
    createDoctor,
    kmEastOf,
} = require("./helpers/factory");

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const ALL_SCOPES = ["VIEW_VITALS", "VIEW_ALERTS", "VIEW_MEDICATIONS", "VIEW_APPOINTMENTS", "RECEIVE_SOS"];

// Some notifications are sent after the response; wait for them.
const eventually = async (check, timeoutMs = 3000) => {
    const deadline = Date.now() + timeoutMs;
    let last;
    while (Date.now() < deadline) {
        last = await check();
        if (last) return last;
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return last;
};

const invite = (patient, email, scopes = ALL_SCOPES, extra = {}) =>
    request(app)
        .post("/api/caregivers/invitations")
        .set(auth(patient.token))
        .send({ email, relationship: "Daughter", scopes, ...extra });

// A patient and a caregiver who has accepted an invitation with `scopes`.
const linked = async (scopes = ALL_SCOPES, extra) => {
    const patient = await createPatient();
    const caregiver = await createPatient();
    const sent = await invite(patient, caregiver.email, scopes, extra);
    assert.equal(sent.status, 201, JSON.stringify(sent.body));

    await request(app)
        .put(`/api/caregivers/invitations/${sent.body.data._id}/accept`)
        .set(auth(caregiver.token))
        .expect(200);

    return { patient, caregiver, linkId: sent.body.data._id };
};

const raiseSos = (account, headers = {}) =>
    request(app)
        .post("/api/emergencies")
        .set({ ...auth(account.token), ...headers })
        .send({ patientLocation: { type: "Point", coordinates: CITY_CENTRE }, emergencyType: "CARDIAC" });

const notificationsOf = (account, type) => Notification.find({ userId: account.userId, type }).lean();

describe("Caregiver invitations", () => {
    it("invites, accepts, shows the person and logs the caregiver's reads", async () => {
        const { patient, caregiver, linkId } = await linked();

        const invitedNote = await notificationsOf(caregiver, "CAREGIVER_INVITATION");
        assert.equal(invitedNote.length, 1);
        assert.equal((await notificationsOf(patient, "CAREGIVER_ACCEPTED")).length, 1);

        const mine = await request(app).get("/api/caregivers").set(auth(patient.token)).expect(200);
        assert.equal(mine.body.data[0]._id, linkId);
        assert.equal(mine.body.data[0].effectiveStatus, "ACTIVE");
        assert.equal(mine.body.data[0].caregiverUserId._id, caregiver.userId);

        const people = await request(app).get("/api/caregivers/people").set(auth(caregiver.token)).expect(200);
        assert.equal(people.body.data.length, 1);
        assert.equal(people.body.data[0].patientId, patient.profile._id);
        assert.equal(people.body.data[0].name, "PATIENT User");
        assert.ok(Array.isArray(people.body.data[0].latestVitals));
        assert.ok(Array.isArray(people.body.data[0].openAlerts));
        assert.equal(people.body.data[0].todayDoses.total, 0);
        assert.equal(people.body.data[0].activeEmergency, null);

        const log = await request(app).get("/api/consents/access-log").set(auth(patient.token)).expect(200);
        assert.equal(log.body.data.length, 1);
        assert.equal(log.body.data[0].actorRole, "CAREGIVER");
        assert.equal(log.body.data[0].action, "CAREGIVER_VIEW_SUMMARY");
        assert.equal(log.body.data[0].actorUserId.name, "PATIENT User");
        assert.equal(log.body.data[0].caregiverLinkId, linkId);
    });

    it("lets the patient revoke at any time", async () => {
        const { patient, caregiver, linkId } = await linked();

        await request(app).put(`/api/caregivers/links/${linkId}/revoke`).set(auth(patient.token)).expect(200);

        const people = await request(app).get("/api/caregivers/people").set(auth(caregiver.token));
        assert.deepEqual(people.body.data, []);

        const direct = await request(app)
            .get(`/api/caregivers/people/${patient.profile._id}/vitals`)
            .set(auth(caregiver.token));
        assert.equal(direct.status, 403);

        assert.equal((await notificationsOf(caregiver, "CAREGIVER_LINK_ENDED")).length, 1);

        const again = await request(app).put(`/api/caregivers/links/${linkId}/revoke`).set(auth(patient.token));
        assert.equal(again.status, 409);
    });

    it("only lets the invitee answer, once", async () => {
        const patient = await createPatient();
        const invitee = await createPatient();
        const stranger = await createPatient();
        const sent = await invite(patient, invitee.email);
        const answer = (account, action) =>
            request(app).put(`/api/caregivers/invitations/${sent.body.data._id}/${action}`).set(auth(account.token));

        const listed = await request(app).get("/api/caregivers/invitations").set(auth(invitee.token)).expect(200);
        assert.equal(listed.body.data.length, 1);
        assert.equal(listed.body.data[0].from.name, "PATIENT User");

        assert.equal((await answer(stranger, "accept")).status, 404);
        assert.equal((await answer(invitee, "decline")).status, 200);
        assert.equal((await answer(invitee, "accept")).status, 404);

        const [link] = (await request(app).get("/api/caregivers").set(auth(patient.token))).body.data;
        assert.equal(link.status, "DECLINED");
    });

    it("validates invitations and never reveals whether an email is registered", async () => {
        const patient = await createPatient();

        assert.equal((await invite(patient, "not-an-email")).status, 400);
        assert.equal((await invite(patient, "x@example.com", ["READ_EVERYTHING"])).status, 400);
        assert.equal((await invite(patient, "x@example.com", ALL_SCOPES, { durationDays: 0 })).status, 400);
        assert.equal((await invite(patient, patient.email)).status, 400);

        // Nobody has this address yet: same answer as for a real account.
        const email = `${unique("later")}@example.com`;
        assert.equal((await invite(patient, email)).status, 201);
        assert.equal((await invite(patient, email)).status, 409);

        // They sign up later and find the invitation waiting.
        await request(app)
            .post("/api/auth/register")
            .send({ name: "New Comer", email, password: PASSWORD, role: "PATIENT" })
            .expect(201);
        const login = await request(app).post("/api/auth/login").send({ email, password: PASSWORD });
        const listed = await request(app).get("/api/caregivers/invitations").set(auth(login.body.data.token));
        assert.equal(listed.body.data.length, 1);
    });

    it("applies the chosen duration from acceptance and stops access when it expires", async () => {
        const { patient, caregiver, linkId } = await linked(["VIEW_VITALS"], { durationDays: 7 });

        const link = await CaregiverLink.findById(linkId);
        const days = (link.expiresAt - link.acceptedAt) / 86400000;
        assert.equal(Math.round(days), 7);

        await CaregiverLink.updateOne({ _id: linkId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });

        const response = await request(app)
            .get(`/api/caregivers/people/${patient.profile._id}/vitals`)
            .set(auth(caregiver.token));
        assert.equal(response.status, 403);

        const [mine] = (await request(app).get("/api/caregivers").set(auth(patient.token))).body.data;
        assert.equal(mine.effectiveStatus, "EXPIRED");
    });
});

describe("Caregiver scopes", () => {
    it("serves only the sections the patient shared, logging each read", async () => {
        const { patient, caregiver } = await linked(["VIEW_VITALS", "VIEW_APPOINTMENTS"]);
        const section = (name) =>
            request(app).get(`/api/caregivers/people/${patient.profile._id}/${name}`).set(auth(caregiver.token));

        assert.equal((await section("vitals")).status, 200);
        assert.equal((await section("appointments")).status, 200);
        assert.equal((await section("medications")).status, 403);
        assert.equal((await section("alerts")).status, 403);
        assert.equal((await section("emergencies")).status, 403);
        assert.equal((await section("passwords")).status, 404);

        const summary = (await request(app).get(`/api/caregivers/people/${patient.profile._id}`).set(auth(caregiver.token))).body.data;
        assert.ok(summary.latestVitals);
        assert.equal(summary.todayDoses, undefined);
        assert.equal(summary.openAlerts, undefined);
        assert.equal("activeEmergency" in summary, false);

        const actions = (await AccessLog.find({ patientId: patient.profile._id, actorRole: "CAREGIVER" }).sort({ createdAt: 1 }))
            .map((log) => log.action);
        assert.deepEqual(actions, ["CAREGIVER_VIEW_VITALS", "CAREGIVER_VIEW_APPOINTMENTS", "CAREGIVER_VIEW_SUMMARY"]);
    });

    it("does not let someone read a person who never invited them", async () => {
        const { patient } = await linked();
        const outsider = await createPatient();

        const response = await request(app)
            .get(`/api/caregivers/people/${patient.profile._id}/vitals`)
            .set(auth(outsider.token));
        assert.equal(response.status, 403);
        assert.equal(await AccessLog.countDocuments({ actorUserId: outsider.userId }), 0);
    });
});

describe("Caregiver notifications", () => {
    it("alerts caregivers with RECEIVE_SOS when an SOS is raised and accepted, once each", async () => {
        const hospital = await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 1) });
        await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 2) });
        const { patient, caregiver } = await linked(["RECEIVE_SOS"]);
        const other = await createPatient();
        const sent = await invite(patient, other.email, ["VIEW_VITALS"]);
        await request(app).put(`/api/caregivers/invitations/${sent.body.data._id}/accept`).set(auth(other.token)).expect(200);

        const sos = await raiseSos(patient);
        assert.equal(sos.status, 201);

        const raised = await notificationsOf(caregiver, "CAREGIVER_SOS_RAISED");
        assert.equal(raised.length, 1);
        assert.equal(raised[0].priority, "CRITICAL");
        assert.equal(String(raised[0].data.emergencyId), sos.body.data._id);

        // The first hospital declines: the SOS moves on but is not "raised" again.
        await request(app)
            .put(`/api/emergencies/${sos.body.data._id}/respond`)
            .set(auth(hospital.token))
            .send({ action: "REJECT" })
            .expect(200);
        const second = await Emergency.findById(sos.body.data._id).populate("hospitalId", "userId");
        const secondHospitalUser = await User.findById(second.hospitalId.userId);
        const login = await request(app).post("/api/auth/login").send({ email: secondHospitalUser.email, password: PASSWORD });

        await request(app)
            .put(`/api/emergencies/${sos.body.data._id}/respond`)
            .set(auth(login.body.data.token))
            .send({ action: "ACCEPT" })
            .expect(200);

        const accepted = await eventually(async () => {
            const found = await notificationsOf(caregiver, "CAREGIVER_SOS_ACCEPTED");
            return found.length ? found : null;
        });
        assert.equal(accepted.length, 1);
        assert.equal((await notificationsOf(caregiver, "CAREGIVER_SOS_RAISED")).length, 1);

        // A caregiver without RECEIVE_SOS hears nothing.
        assert.equal(await Notification.countDocuments({ userId: other.userId, type: /^CAREGIVER_SOS/ }), 0);
    });

    it("tells caregivers with VIEW_ALERTS about vital alerts", async () => {
        const { patient, caregiver } = await linked(["VIEW_ALERTS"]);
        const { caregiver: vitalsOnly } = await (async () => {
            const viewer = await createPatient();
            const sent = await invite(patient, viewer.email, ["VIEW_VITALS"]);
            await request(app).put(`/api/caregivers/invitations/${sent.body.data._id}/accept`).set(auth(viewer.token));
            return { caregiver: viewer };
        })();

        await request(app)
            .post("/api/vitals/batch")
            .set(auth(patient.token))
            .send({
                readings: [{
                    type: "SPO2",
                    value: 85,
                    measuredAt: new Date(Date.now() - 60000).toISOString(),
                    source: { kind: "WEARABLE" },
                }],
            })
            .expect(200);

        const [alert] = await notificationsOf(caregiver, "CAREGIVER_VITAL_ALERT");
        assert.ok(alert);
        assert.equal(alert.priority, "CRITICAL");
        assert.match(alert.title, /PATIENT User/);
        assert.equal((await notificationsOf(vitalsOnly, "CAREGIVER_VITAL_ALERT")).length, 0);
    });

    it("tells caregivers with VIEW_MEDICATIONS once when 2+ doses are missed in a day", async () => {
        const { patient, caregiver } = await linked(["VIEW_MEDICATIONS"]);
        const DAY = "2026-01-10";
        const at = (time) => zonedToUtc(DAY, time, "Asia/Kolkata");

        const created = await request(app)
            .post("/api/medications")
            .set(auth(patient.token))
            .send({ name: "Metformin", timesOfDay: ["08:00", "14:00"], startDate: DAY })
            .expect(201);
        await MedicationSchedule.updateOne({ _id: created.body.data._id }, { $set: { effectiveFrom: at("00:00") } });

        await runMedicationSweep(at("10:30"));
        assert.equal((await notificationsOf(caregiver, "CAREGIVER_MISSED_DOSES")).length, 0);

        await runMedicationSweep(at("14:05"));
        await runMedicationSweep(at("16:30"));
        await runMedicationSweep(at("16:31"));

        const sent = await notificationsOf(caregiver, "CAREGIVER_MISSED_DOSES");
        assert.equal(sent.length, 1);
        assert.equal(sent[0].data.date, DAY);
    });
});

describe("Dependants and acting for them", () => {
    const createDependant = (guardian, body = {}) =>
        request(app)
            .post("/api/caregivers/dependants")
            .set(auth(guardian.token))
            .send({ name: "Lakshmi Reddy", relationship: "Mother", gender: "FEMALE", bloodGroup: "B+", ...body });

    const as = (guardian, dependantId) => ({ ...auth(guardian.token), "X-Acting-For": dependantId });

    it("creates a dependant with no way to sign in", async () => {
        const guardian = await createPatient();

        assert.equal((await createDependant(guardian, { name: "L" })).status, 400);

        const created = await createDependant(guardian);
        assert.equal(created.status, 201);
        assert.equal(created.body.data.name, "Lakshmi Reddy");
        assert.equal(created.body.data.relationship, "Mother");

        const record = await Patient.findById(created.body.data._id).populate("userId");
        assert.equal(String(record.managedBy), guardian.userId);
        assert.equal(record.userId.isActive, false);

        const login = await request(app).post("/api/auth/login").send({ email: record.userId.email, password: PASSWORD });
        assert.notEqual(login.status, 200);

        const list = await request(app).get("/api/caregivers/dependants").set(auth(guardian.token));
        assert.equal(list.body.data.length, 1);
    });

    it("lets the guardian act for the dependant on patient endpoints", async () => {
        const guardian = await createPatient({ bloodGroup: "O+" });
        const { body } = await createDependant(guardian);
        const dependantId = body.data._id;

        const profile = await request(app).get("/api/patients/profile").set(as(guardian, dependantId)).expect(200);
        assert.equal(profile.body.data._id, dependantId);
        assert.equal(profile.body.data.bloodGroup, "B+");

        await request(app)
            .put("/api/patients/profile")
            .set(as(guardian, dependantId))
            .send({ allergies: ["Sulfa"] })
            .expect(200);

        await request(app)
            .post("/api/vitals/batch")
            .set(as(guardian, dependantId))
            .send({ readings: [{ type: "HEART_RATE", value: 70, measuredAt: new Date().toISOString(), source: { kind: "MANUAL" } }] })
            .expect(200);

        const medicine = await request(app)
            .post("/api/medications")
            .set(as(guardian, dependantId))
            .send({ name: "Thyroxine", timesOfDay: ["07:00"] })
            .expect(201);
        assert.equal(medicine.body.data.patientId, dependantId);

        const theirs = await request(app).get("/api/vitals").set(as(guardian, dependantId));
        const mine = await request(app).get("/api/vitals").set(auth(guardian.token));
        assert.equal(theirs.body.data.length, 1);
        assert.equal(mine.body.data.length, 0);

        const ownProfile = await request(app).get("/api/patients/profile").set(auth(guardian.token));
        assert.equal(ownProfile.body.data.bloodGroup, "O+");
        assert.deepEqual((await Patient.findById(dependantId)).allergies, ["Sulfa"]);

        // Endpoints outside the acting-for list stay the guardian's own.
        const family = await request(app).get("/api/caregivers/dependants").set(as(guardian, dependantId));
        assert.equal(family.body.data.length, 1);
    });

    it("blocks anyone who is not the dependant's guardian", async () => {
        const guardian = await createPatient();
        const intruder = await createPatient();
        const { body } = await createDependant(guardian);

        const blocked = await request(app).get("/api/patients/profile").set(as(intruder, body.data._id));
        assert.equal(blocked.status, 403);

        // Nor can a patient "act for" another ordinary patient.
        const other = await request(app).get("/api/medications").set(as(intruder, guardian.profile._id));
        assert.equal(other.status, 403);

        const invalid = await request(app).get("/api/patients/profile").set(as(guardian, "not-an-id"));
        assert.equal(invalid.status, 400);

        const noToken = await request(app).get("/api/patients/profile").set("X-Acting-For", body.data._id);
        assert.equal(noToken.status, 401);
    });

    it("books an appointment for the dependant", async () => {
        const hospital = await createHospital();
        const days = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
        const doctor = (await createDoctor(hospital, {
            consultationTimings: days.map((day) => ({ day, startTime: "09:00", endTime: "12:00" })),
        })).profile;

        const guardian = await createPatient();
        const { body } = await createDependant(guardian);
        const tomorrow = localDateOf(new Date(Date.now() + 86400000), "Asia/Kolkata");
        const slots = (await request(app).get(`/api/doctors/${doctor._id}/slots?date=${tomorrow}`)).body.data.slots;

        const booked = await request(app)
            .post("/api/appointments")
            .set(as(guardian, body.data._id))
            .send({ doctorId: doctor._id, hospitalId: hospital.profile._id, appointmentDate: slots[0].startAt, reason: "Knee pain" });
        assert.equal(booked.status, 201, JSON.stringify(booked.body));
        assert.equal(booked.body.data.patientId, body.data._id);

        const theirs = await request(app).get("/api/appointments/my").set(as(guardian, body.data._id));
        const mine = await request(app).get("/api/appointments/my").set(auth(guardian.token));
        assert.equal(theirs.body.data.length, 1);
        assert.equal(mine.body.data.length, 0);
    });

    it("raises an SOS on the dependant's behalf and routes their updates to the guardian", async () => {
        const hospital = await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 1) });
        const guardian = await createPatient();
        const { body } = await createDependant(guardian);
        const dependantId = body.data._id;

        const sos = await raiseSos(guardian, { "X-Acting-For": dependantId });
        assert.equal(sos.status, 201);
        assert.equal(sos.body.data.patientId, dependantId);
        assert.equal(sos.body.data.raisedBy, guardian.userId);

        const inbox = await request(app).get("/api/emergencies/hospital/inbox").set(auth(hospital.token));
        const [incoming] = inbox.body.data.incoming;
        assert.equal(incoming.patientId.userId.name, "Lakshmi Reddy");
        assert.equal(incoming.raisedBy.name, "PATIENT User");

        const theirs = await request(app).get("/api/emergencies/my").set(as(guardian, dependantId));
        const mine = await request(app).get("/api/emergencies/my").set(auth(guardian.token));
        assert.equal(theirs.body.data.length, 1);
        assert.equal(theirs.body.data[0].raisedBy.name, "PATIENT User");
        assert.equal(mine.body.data.length, 0);

        await request(app)
            .put(`/api/emergencies/${sos.body.data._id}/respond`)
            .set(auth(hospital.token))
            .send({ action: "ACCEPT" })
            .expect(200);

        const update = await eventually(() =>
            Notification.findOne({ userId: guardian.userId, type: "EMERGENCY_HOSPITAL_ACCEPTED" }).lean()
        );
        assert.ok(update, "guardian is told about the dependant's SOS");
        assert.match(update.title, /^Lakshmi Reddy: /);
        assert.equal(String(update.data.actingForPatientId), dependantId);
    });

    it("tells the dependant's caregivers who raised the SOS", async () => {
        await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 1) });
        const guardian = await createPatient();
        const { body } = await createDependant(guardian);
        const sibling = await createPatient();

        // The guardian shares the dependant's SOS with a sibling.
        await CaregiverLink.create({
            patientId: body.data._id,
            patientUserId: guardian.userId,
            inviteeEmail: sibling.email,
            caregiverUserId: sibling.userId,
            scopes: ["RECEIVE_SOS"],
            status: "ACTIVE",
        });

        await raiseSos(guardian, { "X-Acting-For": body.data._id }).expect(201);

        const [note] = await notificationsOf(sibling, "CAREGIVER_SOS_RAISED");
        assert.match(note.title, /Lakshmi Reddy raised an SOS/);
        assert.match(note.body, /Raised by PATIENT User for Lakshmi Reddy/);
    });
});
