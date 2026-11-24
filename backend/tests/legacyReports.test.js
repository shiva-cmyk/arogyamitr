const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const MedicalReport = require("../src/modules/reports/legacyMedicalReport.model");
const Report = require("../src/modules/reports/report.model");
const {
    migrateLegacyMedicalReports,
} = require("../src/modules/reports/legacyMigration");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const { auth, createPatient } = require("./helpers/factory");

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const legacyReport = (patient, fields = {}) =>
    MedicalReport.create({
        patientId: patient.profile._id,
        reportType: "Blood Test",
        reportName: "CBC March",
        fileUrl: "https://lab.example.com/cbc.pdf",
        ...fields,
    });

describe("Retired /api/medical-reports", () => {
    it("answers 410 Gone and points to /api/reports", async () => {
        const patient = await createPatient();

        for (const call of [
            request(app).get("/api/medical-reports/my").set(auth(patient.token)),
            request(app).post("/api/medical-reports").set(auth(patient.token)).send({}),
        ]) {
            const response = await call;

            assert.equal(response.status, 410);
            assert.match(response.body.message, /\/api\/reports/);
            assert.match(response.headers.link, /\/api\/reports/);
        }
    });
});

describe("Legacy report migration", () => {
    it("copies each legacy record once and maps its fields", async () => {
        const patient = await createPatient();
        await legacyReport(patient);
        await legacyReport(patient, {
            reportType: "Thyroid panel",
            reportName: "TSH",
            analysisStatus: "PENDING",
        });

        const first = await migrateLegacyMedicalReports();
        const second = await migrateLegacyMedicalReports();

        assert.equal(first.migrated, 2);
        assert.equal(second.migrated, 0);
        assert.equal(second.alreadyMigrated, 2);
        assert.equal(await Report.countDocuments(), 2);

        const cbc = await Report.findOne({ title: "CBC March" });
        assert.equal(cbc.reportType, "BLOOD_TEST");
        assert.equal(cbc.source, "LINK");
        assert.equal(String(cbc.uploadedBy), patient.userId);

        // Unknown types become OTHER (keeping the original), and an
        // unfinished legacy analysis is not carried over as in-progress.
        const tsh = await Report.findOne({ title: "TSH" });
        assert.equal(tsh.reportType, "OTHER");
        assert.match(tsh.description, /Thyroid panel/);
        assert.equal(tsh.analysis.status, "NOT_REQUESTED");
    });

    it("shows migrated reports in the patient's report list", async () => {
        const patient = await createPatient();
        await legacyReport(patient);
        await migrateLegacyMedicalReports();

        const response = await request(app)
            .get("/api/reports/my")
            .set(auth(patient.token));

        assert.equal(response.status, 200);
        assert.equal(response.body.data.length, 1);
        assert.equal(response.body.data[0].title, "CBC March");
    });

    it("writes nothing on a dry run", async () => {
        const patient = await createPatient();
        await legacyReport(patient);

        const result = await migrateLegacyMedicalReports({ apply: false });

        assert.equal(result.toMigrate, 1);
        assert.equal(await Report.countDocuments(), 0);
    });
});
