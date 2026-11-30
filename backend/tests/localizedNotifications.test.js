// Notifications and SMS are written in the recipient's preferred language
// (English stays the default; the English texts are covered by the other
// suites).
const { describe, it, before, after, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const Notification = require("../src/modules/notifications/notification.model");
const { CaregiverLink } = require("../src/modules/caregivers/caregiver.model");
const { clearOutbox, getOutbox } = require("../src/services/sms");
const { t, msg } = require("../src/i18n");
const { localDateOf } = require("../src/utils/zonedTime");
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
    kmEastOf,
} = require("./helpers/factory");
const { waitForSms, settle } = require("./helpers/sms");

before(connectTestDatabase);
beforeEach(async () => {
    await clearTestDatabase();
    clearOutbox();
});
afterEach(settle);
after(closeTestDatabase);

const setLanguage = (account, preferredLanguage) =>
    request(app)
        .put("/api/auth/preferences")
        .set(auth(account.token))
        .send({ preferredLanguage })
        .expect(200);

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

const latest = (account, type) =>
    eventually(() => Notification.findOne({ userId: account.userId, type }).sort({ createdAt: -1 }).lean());

const linkCaregiver = (patient, caregiver, scopes) =>
    CaregiverLink.create({
        patientId: patient.profile._id,
        patientUserId: patient.userId,
        inviteeEmail: caregiver.email,
        caregiverUserId: caregiver.userId,
        scopes,
        status: "ACTIVE",
    });

const raiseSos = (account, headers = {}) =>
    request(app)
        .post("/api/emergencies")
        .set({ ...auth(account.token), ...headers })
        .send({ patientLocation: { type: "Point", coordinates: CITY_CENTRE }, emergencyType: "CARDIAC" });

describe("Notifications in the recipient's language", () => {
    it("appointment request (doctor in Telugu) and confirmation (patient in Hindi)", async () => {
        const hospital = await createHospital();
        const doctor = await createDoctor(hospital, {
            consultationTimings: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]
                .map((day) => ({ day, startTime: "10:00", endTime: "11:00" })),
        });
        const patient = await createPatient();
        await setLanguage(doctor, "te");
        await setLanguage(patient, "hi");

        const date = localDateOf(new Date(Date.now() + 86400000), "Asia/Kolkata");
        const [slot] = (await request(app).get(`/api/doctors/${doctor.profile._id}/slots?date=${date}`)).body.data.slots;
        const booked = await request(app)
            .post("/api/appointments")
            .set(auth(patient.token))
            .send({
                doctorId: doctor.profile._id,
                hospitalId: hospital.profile._id,
                appointmentDate: slot.startAt,
                reason: "Review",
            });
        assert.equal(booked.status, 201, JSON.stringify(booked.body));

        const requested = await latest(doctor, "APPOINTMENT_REQUESTED");
        assert.equal(requested.title, "కొత్త అపాయింట్‌మెంట్ అభ్యర్థన");
        assert.equal(requested.body, t("te", "appointment.requested.body", { date: new Date(slot.startAt) }));

        await request(app)
            .put(`/api/appointments/${booked.body.data._id}/status`)
            .set(auth(doctor.token))
            .send({ status: "CONFIRMED" })
            .expect(200);

        const confirmed = await latest(patient, "APPOINTMENT_CONFIRMED");
        assert.equal(confirmed.title, "आपका अपॉइंटमेंट पक्का हो गया है");
        assert.equal(String(confirmed.data.appointmentId), String(booked.body.data._id));
    });

    it("critical vital alert: patient in Telugu, caregiver in Hindi, both told to call 108 / 112", async () => {
        const patient = await createPatient();
        const caregiver = await createPatient();
        await setLanguage(patient, "te");
        await setLanguage(caregiver, "hi");
        await linkCaregiver(patient, caregiver, ["VIEW_ALERTS"]);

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

        const alert = msg("vitals.alert.message", { vital: msg("vitals.type.SPO2"), reading: "85 %" });

        const own = await latest(patient, "VITAL_ALERT");
        assert.equal(own.title, t("te", "vitals.alert.critical.title", { alert }));
        assert.match(own.title, /^అత్యవసరం: ఆక్సిజన్ స్థాయి \(SpO2\) 85 %/);
        assert.equal(own.body, t("te", "vitals.alert.critical.body"));
        assert.match(own.body, /108 \/ 112/);
        assert.match(own.body, /SOS/);
        assert.equal(own.priority, "CRITICAL");
        assert.deepEqual(own.data.call, ["108", "112"]);

        const family = await latest(caregiver, "CAREGIVER_VITAL_ALERT");
        assert.equal(family.title, t("hi", "caregiver.vitalAlert.critical.title", { name: "PATIENT User", alert }));
        assert.match(family.title, /^तुरंत ध्यान दें: PATIENT User: ऑक्सीजन स्तर \(SpO2\) 85 %/);
        assert.match(family.body, /108 या 112/);
        assert.equal(family.priority, "CRITICAL");
    });

    it("SOS: a Telugu-speaking caregiver gets the alert in Telugu, the hospital in English", async () => {
        const hospital = await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 1) });
        const patient = await createPatient();
        const caregiver = await createPatient();
        await setLanguage(caregiver, "te");
        await linkCaregiver(patient, caregiver, ["RECEIVE_SOS"]);

        await raiseSos(patient).expect(201);

        const note = await latest(caregiver, "CAREGIVER_SOS_RAISED");
        assert.equal(note.title, "🚨 PATIENT User SOS పంపారు");
        assert.equal(note.body, "వెంటనే వారికి కాల్ చేయండి. వారు అందుబాటులో లేకపోతే, 108 లేదా 112కు కాల్ చేయండి.");
        assert.equal(note.priority, "CRITICAL");
        assert.equal(note.data.emergencyType, "CARDIAC");

        const incoming = await latest(hospital, "EMERGENCY_INCOMING");
        assert.equal(incoming.title, "🚨 Incoming SOS: Heart problem");
        assert.equal(incoming.priority, "CRITICAL");
    });

    it("SOS: tells a Hindi-speaking patient to call 108 or 112 when no hospital is available", async () => {
        const patient = await createPatient();
        await setLanguage(patient, "hi");

        await raiseSos(patient).expect(201);

        const fallback = await latest(patient, "EMERGENCY_NO_HOSPITAL");
        assert.equal(fallback.title, "पास में कोई अस्पताल उपलब्ध नहीं है। अभी 108 या 112 पर कॉल करें");
        assert.deepEqual(fallback.data.call, ["108", "112"]);
    });

    it("a dependant's notification is written in the guardian's language", async () => {
        const hospital = await createHospital({ coordinates: kmEastOf(CITY_CENTRE, 1) });
        const guardian = await createPatient();
        await setLanguage(guardian, "hi");

        const dependant = await request(app)
            .post("/api/caregivers/dependants")
            .set(auth(guardian.token))
            .send({ name: "Lakshmi Reddy", relationship: "Mother", gender: "FEMALE" });
        assert.equal(dependant.status, 201, JSON.stringify(dependant.body));

        const sos = await raiseSos(guardian, { "X-Acting-For": dependant.body.data._id }).expect(201);
        await request(app)
            .put(`/api/emergencies/${sos.body.data._id}/respond`)
            .set(auth(hospital.token))
            .send({ action: "ACCEPT" })
            .expect(200);

        const update = await latest(guardian, "EMERGENCY_HOSPITAL_ACCEPTED");
        assert.equal(update.title, "Lakshmi Reddy: एक अस्पताल ने आपकी इमरजेंसी स्वीकार कर ली है");
    });
});

describe("Emergency-contact SMS in the patient's language", () => {
    it("writes the SOS texts in Telugu, with 108 / 112 before the location link", async () => {
        const patient = await createPatient({ emergencyContact: { name: "Ravi", phone: "9876500000" } });
        await setLanguage(patient, "te");

        await raiseSos(patient).expect(201);

        const [raised] = await waitForSms((m) => /SOS పంపారు/.test(m.message));
        assert.match(raised.message, /^Arogya Mitra: PATIENT User SOS పంపారు\. /);
        assert.match(raised.message, /https:\/\/maps\.google\.com\/\?q=17\.38500,78\.48670$/);

        const [noHospital] = await waitForSms((m) => /108/.test(m.message));
        assert.equal(
            noHospital.message,
            `Arogya Mitra: ${t("te", "sms.noHospital", { name: "PATIENT User" })} ${t("te", "sms.location", {
                link: "https://maps.google.com/?q=17.38500,78.48670",
            })}`
        );
        assert.ok(noHospital.message.indexOf("112") < noHospital.message.indexOf("https://"));

        for (const sms of getOutbox()) {
            assert.ok(sms.message.length <= 320, sms.message);
            assert.ok(!/cardiac|గుండె/i.test(sms.message), "no medical details");
        }
    });

    it("writes the hospital-accepted text in Hindi", async () => {
        const hospital = await createHospital({ phone: "04012345678" });
        const patient = await createPatient({ emergencyContact: { name: "Ravi", phone: "9876500000" } });
        await setLanguage(patient, "hi");

        const sos = await raiseSos(patient).expect(201);
        await request(app)
            .put(`/api/emergencies/${sos.body.data._id}/respond`)
            .set(auth(hospital.token))
            .send({ action: "ACCEPT" })
            .expect(200);

        const [accepted] = await waitForSms((m) => /स्वीकार/.test(m.message));
        assert.equal(
            accepted.message,
            `Arogya Mitra: ${hospital.profile.hospitalName} ने PATIENT User का SOS स्वीकार कर लिया है। अस्पताल का फ़ोन: 04012345678।`
        );
    });
});
