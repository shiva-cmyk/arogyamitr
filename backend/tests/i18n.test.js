// The server-side translation helper and its catalogues (no database).
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");

const i18n = require("../src/i18n");
const { extractLabResults } = require("../src/services/aiService");

const { t, msg, dateOnly, render, normalizeLanguage, CATALOGUES, SUPPORTED_LANGUAGES } = i18n;

const paramsOf = (template) =>
    [...template.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]).sort();

const SCRIPT = { hi: /\p{Script=Devanagari}/u, te: /\p{Script=Telugu}/u };

describe("i18n helper", () => {
    it("interpolates {{params}} and renders nested messages in the same language", () => {
        assert.equal(
            t("en", "medication.reminder.titleWithDosage", { medicine: "Metformin", dosage: "500 mg" }),
            "Time for Metformin (500 mg)"
        );

        const alert = msg("vitals.alert.message", {
            vital: msg("vitals.type.BLOOD_PRESSURE"),
            reading: "190/125 mmHg",
        });

        assert.equal(t("hi", "vitals.alert.critical.title", { alert }), "तुरंत ध्यान दें: रक्तचाप (BP) 190/125 mmHg सुरक्षित सीमा से बाहर है");
        assert.equal(t("te", "vitals.alert.critical.title", { alert }), "అత్యవసరం: రక్తపోటు (BP) 190/125 mmHg సురక్షిత పరిధికి బయట ఉంది");
    });

    it("never translates data values passed as params", () => {
        const title = t("te", "medication.reminder.title", { medicine: "Dolo 650" });
        assert.match(title, /^Dolo 650 /);
    });

    it("formats dates in India time, in the reader's locale", () => {
        const date = new Date("2026-03-01T04:30:00Z"); // 10:00 IST

        assert.equal(t("en", "appointment.reminder.body", { date }), "Appointment at 1 Mar 2026, 10:00 am");
        assert.match(t("hi", "appointment.reminder.body", { date }), /^अपॉइंटमेंट का समय: 1 .*2026.*10:00/);
        assert.match(t("te", "consent.recordsShared.body", { date: dateOnly(date) }), /^1 .*2026 వరకు/);
    });

    it("leaves a missing param empty rather than showing braces", () => {
        assert.equal(t("en", "medication.reminder.title", {}), "Time for ");
    });

    it("treats an unknown or missing language as English", () => {
        assert.equal(t("fr", "appointment.confirmed.title"), "Your appointment is confirmed");
        assert.equal(t(undefined, "appointment.confirmed.title"), "Your appointment is confirmed");
        assert.equal(normalizeLanguage("HI"), "en");
        assert.equal(normalizeLanguage("te"), "te");
    });

    it("falls back to English for a missing translation, then to the key", () => {
        const key = "appointment.confirmed.title";
        const saved = CATALOGUES.hi[key];

        try {
            delete CATALOGUES.hi[key];
            assert.equal(t("hi", key), "Your appointment is confirmed");
        } finally {
            CATALOGUES.hi[key] = saved;
        }

        assert.equal(t("hi", "no.such.key"), "no.such.key");
    });

    it("picks _one/_other plural forms from count", () => {
        assert.equal(t("en", "caregiver.missedDoses.title", { name: "Asha", count: 1 }), "Asha has missed 1 dose today");
        assert.equal(t("en", "caregiver.missedDoses.title", { name: "Asha", count: 3 }), "Asha has missed 3 doses today");
        assert.match(t("hi", "caregiver.missedDoses.title", { name: "Asha", count: 3 }), /3 खुराकें/);
        assert.match(t("te", "caregiver.missedDoses.title", { name: "Asha", count: 1 }), /1 మోతాదు మందు/);
    });

    it("renders strings as given and messages in the requested language", () => {
        assert.equal(render("hi", "Take after food"), "Take after food");
        assert.equal(render("te", undefined), undefined);
        assert.equal(render("hi", msg("emergency.arriving.title")), "आपकी एम्बुलेंस पहुँचने वाली है");
    });
});

describe("i18n catalogues", () => {
    const enKeys = Object.keys(CATALOGUES.en).sort();

    it("supports exactly en, hi and te", () => {
        assert.deepEqual([...SUPPORTED_LANGUAGES], ["en", "hi", "te"]);
    });

    for (const lang of ["hi", "te"]) {
        it(`${lang} has every English key, no extras, and the same {{params}}`, () => {
            assert.deepEqual(Object.keys(CATALOGUES[lang]).sort(), enKeys);

            for (const key of enKeys) {
                const value = CATALOGUES[lang][key];
                assert.equal(typeof value, "string", `${lang}:${key}`);
                assert.ok(value.trim().length > 0, `${lang}:${key} is empty`);
                assert.deepEqual(paramsOf(value), paramsOf(CATALOGUES.en[key]), `${lang}:${key} params`);
            }
        });

        it(`${lang} texts are written in the ${lang === "hi" ? "Devanagari" : "Telugu"} script`, () => {
            for (const key of enKeys) {
                const words = CATALOGUES[lang][key].replace(/\{\{\s*\w+\s*\}\}/g, "").replace(/[^\p{L}]/gu, "");
                if (words.length === 0) continue; // e.g. "{{name}}: {{alert}}"
                assert.match(CATALOGUES[lang][key], SCRIPT[lang], `${lang}:${key}`);
            }
        });

        it(`${lang} keeps every "call 108 / 112" instruction, in digits`, () => {
            const safetyKeys = enKeys.filter((key) => /108/.test(CATALOGUES.en[key]));
            assert.deepEqual(safetyKeys, [
                "caregiver.sos.raised.body",
                "caregiver.vitalAlert.critical.body",
                "emergency.noHospital.title",
                "sms.noHospital",
                "vitals.alert.critical.body",
            ]);

            for (const key of safetyKeys) {
                assert.match(CATALOGUES[lang][key], /108/, `${lang}:${key}`);
                assert.match(CATALOGUES[lang][key], /112/, `${lang}:${key}`);
            }

            // Critical vital alerts also point to the SOS button.
            assert.match(CATALOGUES[lang]["vitals.alert.critical.body"], /SOS/);
        });
    }
});

describe("AI service language", () => {
    let server;
    let received = [];

    before(async () => {
        server = http.createServer((req, res) => {
            let body = "";
            req.on("data", (chunk) => (body += chunk));
            req.on("end", () => {
                received.push(JSON.parse(body || "{}"));
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ source: "TEXT", lab_results: [], summary: "", warnings: [] }));
            });
        });
        await new Promise((resolve) => server.listen(0, resolve));
        process.env.AI_SERVICE_URL = `http://127.0.0.1:${server.address().port}`;
    });

    beforeEach(() => {
        received = [];
    });

    after(() => new Promise((resolve) => server.close(resolve)));

    const extract = (language) =>
        extractLabResults({
            buffer: Buffer.from("Hemoglobin 11.2 g/dL"),
            mimeType: "text/plain",
            redactTerms: [],
            allowVision: false,
            language,
        });

    it("sends the reader's language with the document", async () => {
        await extract("hi");
        await extract("te");
        assert.deepEqual(received.map((body) => body.language), ["hi", "te"]);
    });

    it("defaults to English when the language is missing or unsupported", async () => {
        await extract(undefined);
        await extract("fr");
        assert.deepEqual(received.map((body) => body.language), ["en", "en"]);
    });
});
