const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const request = require("supertest");

const app = require("../src/app");
const Report = require("../src/modules/reports/report.model");
const { AccessLog } = require("../src/modules/consents/consent.model");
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
after(async () => {
    await closeTestDatabase();
    fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true });
});

const PDF = Buffer.concat([
    Buffer.from("%PDF-1.4\n"),
    Buffer.from("Hemoglobin 11.2 g/dL\n%%EOF"),
]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const FAKE_PDF = Buffer.from("<script>alert(1)</script>");

const upload = (patient, buffer, filename, fields = {}) => {
    let req = request(app)
        .post("/api/reports/upload")
        .set(auth(patient.token))
        .attach("file", buffer, filename);

    const values = {
        reportType: "BLOOD_TEST",
        title: "CBC November",
        reportDate: "2026-11-01",
        ...fields,
    };

    for (const [key, value] of Object.entries(values)) {
        req = req.field(key, value);
    }

    return req;
};

describe("Report upload", () => {
    it("stores a PDF and lets the owner download it", async () => {
        const patient = await createPatient();

        const created = await upload(patient, PDF, "cbc.pdf");

        assert.equal(created.status, 201);
        assert.equal(created.body.data.source, "UPLOAD");
        assert.equal(created.body.data.fileType, "application/pdf");
        assert.equal(created.body.data.storageKey, undefined);
        assert.equal(created.body.data.checksum.length, 64);
        assert.equal(
            created.body.data.fileUrl,
            `/api/reports/${created.body.data._id}/file`
        );

        const file = await request(app)
            .get(created.body.data.fileUrl)
            .set(auth(patient.token))
            .buffer(true)
            .parse((res, done) => {
                const chunks = [];
                res.on("data", (c) => chunks.push(c));
                res.on("end", () => done(null, Buffer.concat(chunks)));
            });

        assert.equal(file.status, 200);
        assert.equal(file.headers["content-type"], "application/pdf");
        assert.equal(file.headers["cache-control"], "private, no-store");
        assert.ok(file.body.equals(PDF));
    });

    it("detects the type from file bytes, not the name", async () => {
        const patient = await createPatient();

        const png = await upload(patient, PNG, "looks-like.pdf");
        assert.equal(png.status, 201);
        assert.equal(png.body.data.fileType, "image/png");

        const fake = await upload(patient, FAKE_PDF, "report.pdf");
        assert.equal(fake.status, 415);
    });

    it("rejects files over 10 MB", async () => {
        const patient = await createPatient();
        const big = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]);

        const response = await upload(patient, big, "big.pdf");

        assert.equal(response.status, 400);
        assert.match(response.body.message, /too large/);
    });

    it("validates metadata and leaves no orphaned record", async () => {
        const patient = await createPatient();

        const response = await upload(patient, PDF, "cbc.pdf", {
            reportType: "HOROSCOPE",
        });

        assert.equal(response.status, 400);
        assert.equal(await Report.countDocuments(), 0);
    });

    it("hides other patients' files", async () => {
        const owner = await createPatient();
        const stranger = await createPatient();
        const created = (await upload(owner, PDF, "cbc.pdf")).body.data;

        const response = await request(app)
            .get(created.fileUrl)
            .set(auth(stranger.token));

        assert.equal(response.status, 404);
    });

    it("lets a consented doctor download, and logs it", async () => {
        const patient = await createPatient();
        const doctor = await createDoctor(await createHospital());
        const created = (await upload(patient, PDF, "cbc.pdf")).body.data;

        const denied = await request(app)
            .get(created.fileUrl)
            .set(auth(doctor.token));
        assert.equal(denied.status, 404);

        await request(app)
            .post("/api/consents")
            .set(auth(patient.token))
            .send({ doctorId: doctor.profile._id, scopes: ["REPORTS"] })
            .expect(201);

        const allowed = await request(app)
            .get(created.fileUrl)
            .set(auth(doctor.token));
        assert.equal(allowed.status, 200);

        const log = await AccessLog.findOne({ action: "DOWNLOAD_REPORT" });
        assert.ok(log);
    });

    it("deletes the stored file with the report", async () => {
        const patient = await createPatient();
        const created = (await upload(patient, PDF, "cbc.pdf")).body.data;
        const { storageKey } = await Report.findById(created._id).select(
            "+storageKey"
        );

        await request(app)
            .delete(`/api/reports/${created._id}`)
            .set(auth(patient.token))
            .expect(200);

        const filePath = require("path").join(
            process.env.UPLOAD_DIR,
            storageKey
        );
        assert.equal(fs.existsSync(filePath), false);
    });
});
