const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const request = require("supertest");

const app = require("../src/app");
const Notification = require("../src/modules/notifications/notification.model");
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

// A stand-in for the Python AI service, recording what it receives.
let fakeAi;
let aiRequests = [];
let aiResponder;

const labResult = (name, code, value, min, max, flag) => ({
    name,
    code,
    display_name: name,
    value,
    value_text: String(value),
    unit: "g/dL",
    reference_min: min,
    reference_max: max,
    reference_text: `${min} - ${max}`,
    flag,
    verified_in_source: true,
});

before(async () => {
    await connectTestDatabase();

    fakeAi = http.createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
            const parsed = JSON.parse(body || "{}");
            aiRequests.push({ headers: req.headers, body: parsed });
            const [status, payload] = aiResponder(parsed);
            res.writeHead(status, { "Content-Type": "application/json" });
            res.end(JSON.stringify(payload));
        });
    });

    await new Promise((resolve) => fakeAi.listen(0, resolve));
    process.env.AI_SERVICE_URL = `http://127.0.0.1:${fakeAi.address().port}`;
    process.env.AI_SERVICE_TOKEN = "internal-test-token";
});

beforeEach(async () => {
    await clearTestDatabase();
    aiRequests = [];
    aiResponder = () => [
        200,
        {
            source: "TEXT",
            lab_results: [labResult("Hemoglobin", "hemoglobin", 11.2, 12, 15, "LOW")],
            summary: "1 test result(s) read. Below range: Hemoglobin 11.2 g/dL.",
            explanation: "Hemoglobin carries oxygen…",
            warnings: [],
        },
    ];
});

after(async () => {
    await new Promise((resolve) => fakeAi.close(resolve));
    await closeTestDatabase();
    fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true });
    delete process.env.AI_SERVICE_URL;
    delete process.env.AI_SERVICE_TOKEN;
});

const PDF = Buffer.from("%PDF-1.4\nHemoglobin 11.2 g/dL 12 - 15\n%%EOF");

const uploadReport = async (patient, reportDate = "2026-10-01") =>
    (
        await request(app)
            .post("/api/reports/upload")
            .set(auth(patient.token))
            .attach("file", PDF, "cbc.pdf")
            .field("reportType", "BLOOD_TEST")
            .field("title", `CBC ${reportDate}`)
            .field("reportDate", reportDate)
    ).body.data;

const consentToAi = (patient, images = false) =>
    request(app)
        .put("/api/patients/ai-consent")
        .set(auth(patient.token))
        .send({ text: true, images })
        .expect(200);

const analyze = (patient, report) =>
    request(app)
        .post(`/api/reports/${report._id}/analyze`)
        .set(auth(patient.token));

const waitForAnalysis = async (patient, report) => {
    for (let i = 0; i < 100; i += 1) {
        const current = await request(app)
            .get(`/api/reports/${report._id}`)
            .set(auth(patient.token));
        const status = current.body.data.analysis?.status;

        if (status === "COMPLETED" || status === "FAILED") {
            return current.body.data;
        }

        await new Promise((resolve) => setTimeout(resolve, 30));
    }

    throw new Error("Analysis did not finish");
};

describe("AI report analysis", () => {
    it("requires the patient's AI consent", async () => {
        const patient = await createPatient();
        const report = await uploadReport(patient);

        const response = await analyze(patient, report);

        assert.equal(response.status, 403);
        assert.equal(aiRequests.length, 0);
    });

    it("analyses in the background, redacts identifiers, and notifies", async () => {
        const patient = await createPatient({
            emergencyContact: { name: "Ravi", phone: "9876500000" },
        });
        await consentToAi(patient);
        const report = await uploadReport(patient);

        const started = await analyze(patient, report);
        assert.equal(started.status, 202);
        assert.equal(started.body.data.analysis.status, "PENDING");

        const done = await waitForAnalysis(patient, report);
        assert.equal(done.analysis.status, "COMPLETED");
        assert.equal(done.analysis.labResults[0].code, "hemoglobin");
        assert.equal(done.analysis.labResults[0].flag, "LOW");
        assert.equal(done.analysis.labResults[0].confirmedByPatient, false);

        const [sent] = aiRequests;
        assert.equal(sent.headers["x-internal-token"], "internal-test-token");
        assert.equal(sent.body.allow_vision, false);
        assert.ok(sent.body.redact_terms.includes("PATIENT User"));
        assert.ok(sent.body.redact_terms.includes("9876500000"));

        const note = await Notification.findOne({ type: "REPORT_ANALYSED" });
        assert.ok(note);
    });

    it("refuses a second analysis while one is running", async () => {
        const patient = await createPatient();
        await consentToAi(patient);
        const report = await uploadReport(patient);

        const [a, b] = await Promise.all([analyze(patient, report), analyze(patient, report)]);

        assert.deepEqual([a.status, b.status].sort(), [202, 409]);
        await waitForAnalysis(patient, report);
    });

    it("lets the patient correct and confirm values, recomputing flags", async () => {
        const patient = await createPatient();
        await consentToAi(patient);
        const report = await uploadReport(patient);
        await analyze(patient, report);
        await waitForAnalysis(patient, report);

        const confirmed = await request(app)
            .put(`/api/reports/${report._id}/lab-results/confirm`)
            .set(auth(patient.token))
            .send({ corrections: [{ index: 0, value: 12.4 }] });

        assert.equal(confirmed.status, 200);
        const [result] = confirmed.body.data.analysis.labResults;
        assert.equal(result.value, 12.4);
        assert.equal(result.flag, "WITHIN_RANGE");
        assert.equal(result.confirmedByPatient, true);
    });

    it("rejects correction indexes that are not plain array positions", async () => {
        const patient = await createPatient();
        await consentToAi(patient);
        const report = await uploadReport(patient);
        await analyze(patient, report);
        await waitForAnalysis(patient, report);

        // "__proto__" and friends must never reach the prototype chain.
        for (const index of ["__proto__", "constructor", "length", "0", 1.5, -1, 99, null]) {
            const res = await request(app)
                .put(`/api/reports/${report._id}/lab-results/confirm`)
                .set(auth(patient.token))
                .send({ corrections: [{ index, value: 42 }] });

            assert.equal(res.status, 400, `index ${JSON.stringify(index)} should be rejected`);
        }

        assert.equal([].value, undefined, "Array.prototype must not be polluted");
        assert.equal({}.value, undefined, "Object.prototype must not be polluted");
    });

    it("builds trends across reports and shares them with consented doctors", async () => {
        const patient = await createPatient();
        const doctor = await createDoctor(await createHospital());
        await consentToAi(patient);

        const older = await uploadReport(patient, "2026-06-01");
        aiResponder = () => [200, { source: "TEXT", lab_results: [labResult("Hb", "hemoglobin", 12.8, 12, 15, "WITHIN_RANGE")], summary: "", warnings: [] }];
        await analyze(patient, older);
        await waitForAnalysis(patient, older);

        const newer = await uploadReport(patient, "2026-10-01");
        aiResponder = () => [200, { source: "TEXT", lab_results: [labResult("Hemoglobin", "hemoglobin", 11.2, 12, 15, "LOW")], summary: "", warnings: [] }];
        await analyze(patient, newer);
        await waitForAnalysis(patient, newer);

        const trends = await request(app)
            .get("/api/reports/trends")
            .set(auth(patient.token));

        assert.equal(trends.status, 200);
        const [hb] = trends.body.data;
        assert.equal(hb.code, "hemoglobin");
        assert.deepEqual(hb.points.map((p) => p.value), [12.8, 11.2]);
        assert.equal(hb.change, -1.6);
        assert.equal(hb.latest.flag, "LOW");

        await request(app)
            .post("/api/consents")
            .set(auth(patient.token))
            .send({ doctorId: doctor.profile._id, scopes: ["REPORTS"] })
            .expect(201);

        const record = await request(app)
            .get(`/api/doctors/patients/${patient.profile._id}`)
            .set(auth(doctor.token));

        assert.equal(record.body.data.trends[0].points.length, 2);
    });

    it("records a failure clearly when the AI service is down", async () => {
        const patient = await createPatient();
        await consentToAi(patient);
        const report = await uploadReport(patient);
        aiResponder = () => [502, { detail: "provider down" }];

        await analyze(patient, report);
        const done = await waitForAnalysis(patient, report);

        assert.equal(done.analysis.status, "FAILED");
        assert.match(done.analysis.errorMessage, /try again later/);
        assert.ok(await Notification.findOne({ type: "REPORT_ANALYSIS_FAILED" }));
    });

    it("validates AI consent input", async () => {
        const patient = await createPatient();

        const response = await request(app)
            .put("/api/patients/ai-consent")
            .set(auth(patient.token))
            .send({ text: false, images: true });

        assert.equal(response.status, 400);
    });
});
