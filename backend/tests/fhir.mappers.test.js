// Unit tests for the pure FHIR mappers: no database needed.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
    buildPrescriptionRecord,
    buildDiagnosticReportRecord,
    buildOPConsultRecord,
    buildWellnessRecord,
    buildCollection,
    parseFrequency,
    parseDuration,
    parseDose,
} = require("../src/modules/fhir/fhir.mappers");
const { validateDocumentBundle } = require("../src/modules/fhir/fhir.validate");
const { PROFILES, ucumFor } = require("../src/modules/fhir/fhir.codes");

const GENERATED_AT = new Date("2026-11-05T10:00:00.000Z");

// 24-hex ids, like Mongo ObjectIds, so the leak check is meaningful.
const oid = (n) => n.toString(16).padStart(24, "a");

const patient = {
    _id: oid(1),
    name: "Asha Reddy",
    gender: "FEMALE",
    dateOfBirth: new Date("1979-06-14T00:00:00.000Z"),
    abha: { number: "91-1111-2222-3333", address: "asha@sbx", verified: true, linkedVia: "ABDM_OTP_AADHAAR" },
};

const doctor = {
    _id: oid(2),
    name: "Dr. Vikram Rao",
    qualification: "MBBS, MD",
    licenseNumber: "TSMC-50000",
    hprId: "71-1234-5678-9012",
};

const hospital = {
    _id: oid(3),
    hospitalName: "Banjara Heart",
    registrationNumber: "TS-HOSP-1001",
    hfrId: "IN3610000001",
    phone: "04066000000",
    address: { city: "Hyderabad", state: "Telangana", country: "India" },
};

const prescription = {
    _id: oid(4),
    appointmentId: oid(5),
    patientId: oid(1),
    doctorId: oid(2),
    hospitalId: oid(3),
    diagnosis: "Stable angina",
    medicines: [
        { _id: oid(6), name: "Aspirin", dosage: "75 mg", frequency: "Once daily", duration: "30 days", instructions: "After breakfast" },
        { _id: oid(7), name: "Metformin", dosage: "500 mg", frequency: "1-0-1", duration: "2 weeks" },
        { _id: oid(8), name: "Paracetamol", dosage: "650 mg", frequency: "SOS", duration: "5 days", route: "Oral" },
    ],
    generalInstructions: "Walk daily",
    prescriptionDate: new Date("2026-10-20T05:00:00.000Z"),
    status: "ACTIVE",
    doctor,
    hospital,
};

const report = {
    _id: oid(9),
    patientId: oid(1),
    reportType: "BLOOD_TEST",
    title: "Blood test Oct",
    reportDate: new Date("2026-10-18T00:00:00.000Z"),
    source: "UPLOAD",
    fileUrl: `/api/reports/${oid(9)}/file`,
    fileName: "blood.pdf",
    fileType: "application/pdf",
    fileSize: 1234,
    createdAt: new Date("2026-10-19T00:00:00.000Z"),
    analysis: {
        status: "COMPLETED",
        analyzedAt: new Date("2026-10-19T01:00:00.000Z"),
        labResults: [
            { name: "Hemoglobin", code: "hemoglobin", displayName: "Hemoglobin", value: 11.4, unit: "g/dL", referenceMin: 12, referenceMax: 15, referenceText: "12.0 - 15.0", flag: "LOW", verifiedInSource: true, confirmedByPatient: true },
            { name: "HbA1c", code: "hba1c", displayName: "HbA1c", value: 6.6, unit: "%", referenceMin: 4, referenceMax: 5.6, flag: "HIGH", verifiedInSource: true },
            { name: "Platelets", code: "platelets", value: 2.5, unit: "lakh/cumm", referenceMin: 1.5, referenceMax: 4.5, flag: "WITHIN_RANGE", verifiedInSource: true },
            { name: "Mystery marker", value: 3, unit: "zz", flag: "NOT_EVALUATED", verifiedInSource: true },
            { name: "Guessed value", code: "ldl", value: 999, unit: "mg/dL", flag: "HIGH", verifiedInSource: false },
            { name: "Blood group", valueText: "B positive", verifiedInSource: true },
        ],
    },
};

const appointment = {
    _id: oid(10),
    patientId: oid(1),
    doctorId: oid(2),
    hospitalId: oid(3),
    appointmentDate: new Date("2026-10-20T04:30:00.000Z"),
    reason: "Chest discomfort on exertion",
    status: "COMPLETED",
    doctorNotes: "ECG normal. <Advised> lipid profile.",
    doctor,
    hospital,
    prescription,
};

const watch = { kind: "WEARABLE", app: "HEALTH_CONNECT", device: "Galaxy Watch 6" };
const vitals = [
    { _id: oid(20), type: "HEART_RATE", value: 76, unit: "bpm", measuredAt: new Date("2026-11-01T03:00:00Z"), source: watch },
    { _id: oid(21), type: "SPO2", value: 97, unit: "%", measuredAt: new Date("2026-11-01T04:00:00Z"), source: watch },
    { _id: oid(22), type: "BLOOD_PRESSURE", systolic: 132, diastolic: 84, unit: "mmHg", measuredAt: new Date("2026-11-02T03:00:00Z"), source: { kind: "CLINICAL_DEVICE", device: "Omron" } },
    { _id: oid(23), type: "TEMPERATURE", value: 36.8, unit: "°C", measuredAt: new Date("2026-11-02T04:00:00Z"), source: { kind: "MANUAL" } },
    { _id: oid(24), type: "RESPIRATORY_RATE", value: 16, unit: "breaths/min", measuredAt: new Date("2026-11-02T05:00:00Z"), source: { kind: "MANUAL" } },
    { _id: oid(25), type: "WEIGHT", value: 66, unit: "kg", measuredAt: new Date("2026-11-03T03:00:00Z"), source: { kind: "MANUAL" } },
    { _id: oid(26), type: "STEPS", value: 6500, unit: "steps", measuredAt: new Date("2026-11-03T15:00:00Z"), source: watch },
    { _id: oid(27), type: "BLOOD_GLUCOSE", value: 118, unit: "mg/dL", measuredAt: new Date("2026-11-04T03:00:00Z"), source: { kind: "CLINICAL_DEVICE" } },
];

const context = { patient, patientDetail: "full", generatedAt: GENERATED_AT };

const resources = (bundle, type) =>
    bundle.entry.map((e) => e.resource).filter((r) => r.resourceType === type);

const composition = (bundle) => bundle.entry[0].resource;

const resolve = (bundle, reference) =>
    bundle.entry.find((e) => e.fullUrl === reference.reference)?.resource;

const assertValid = (bundle) => assert.deepEqual(validateDocumentBundle(bundle), []);

describe("FHIR PrescriptionRecord", () => {
    const bundle = buildPrescriptionRecord(prescription, context);

    it("is a valid NRCeS document bundle with the Composition first", () => {
        assertValid(bundle);
        assert.equal(bundle.type, "document");
        assert.deepEqual(bundle.meta.profile, [PROFILES.DocumentBundle]);
        assert.equal(bundle.timestamp, GENERATED_AT.toISOString());

        const doc = composition(bundle);
        assert.deepEqual(doc.meta.profile, [PROFILES.PrescriptionRecord]);
        assert.equal(doc.type.coding[0].system, "http://snomed.info/sct");
        assert.equal(doc.type.coding[0].code, "440545006");
        assert.equal(doc.status, "final");
        assert.equal(doc.title, "Prescription record");
    });

    it("has one MedicationRequest per medicine, all listed in the section", () => {
        const requests = resources(bundle, "MedicationRequest");
        assert.equal(requests.length, 3);
        assert.equal(composition(bundle).section[0].entry.length, 3);
        composition(bundle).section[0].entry.forEach((entry) => assert.equal(entry.type, "MedicationRequest"));

        const aspirin = requests.find((r) => r.medicationCodeableConcept.text === "Aspirin");
        assert.equal(aspirin.intent, "order");
        assert.equal(aspirin.status, "active");
        const dosage = aspirin.dosageInstruction[0];
        assert.match(dosage.text, /75 mg, Once daily, for 30 days\. After breakfast/);
        assert.deepEqual(dosage.timing.repeat, {
            frequency: 1,
            period: 1,
            periodUnit: "d",
            boundsDuration: { value: 30, unit: "days", system: "http://unitsofmeasure.org", code: "d" },
        });
        assert.deepEqual(dosage.doseAndRate[0].doseQuantity, {
            value: 75,
            unit: "mg",
            system: "http://unitsofmeasure.org",
            code: "mg",
        });

        const metformin = requests.find((r) => r.medicationCodeableConcept.text === "Metformin");
        assert.equal(metformin.dosageInstruction[0].timing.repeat.frequency, 2);
        assert.deepEqual(metformin.dosageInstruction[0].timing.repeat.when, ["MORN", "NIGHT"]);

        const paracetamol = requests.find((r) => r.medicationCodeableConcept.text === "Paracetamol");
        assert.equal(paracetamol.dosageInstruction[0].asNeededBoolean, true);
        assert.equal(paracetamol.dosageInstruction[0].route.text, "Oral");
    });

    it("links the diagnosis as a Condition and resolves every reference", () => {
        const [condition] = resources(bundle, "Condition");
        assert.equal(condition.code.text, "Stable angina");
        resources(bundle, "MedicationRequest").forEach((request) => {
            assert.equal(resolve(bundle, request.reasonReference[0]), condition);
            assert.equal(resolve(bundle, request.requester).resourceType, "Practitioner");
            assert.equal(resolve(bundle, request.subject).resourceType, "Patient");
        });
    });

    it("identifies the practitioner by HPR id and the organisation by HFR id", () => {
        const [practitioner] = resources(bundle, "Practitioner");
        assert.deepEqual(
            practitioner.identifier.map((i) => [i.system, i.value]),
            [
                ["https://doctor.ndhm.gov.in", "71-1234-5678-9012"],
                ["https://arogyamitra.in/fhir/sid/medical-council-registration", "TSMC-50000"],
            ]
        );
        const [organization] = resources(bundle, "Organization");
        assert.equal(organization.identifier[0].system, "https://facility.ndhm.gov.in");
        assert.equal(organization.identifier[0].value, "IN3610000001");
        assert.equal(composition(bundle).custodian.reference, `urn:uuid:${organization.id}`);
    });

    it("includes a verified ABHA number on the Patient", () => {
        const [fhirPatient] = resources(bundle, "Patient");
        assert.ok(fhirPatient.identifier.some((i) => i.system === "https://healthid.ndhm.gov.in" && i.value === "91-1111-2222-3333"));
        assert.equal(fhirPatient.gender, "female");
        assert.equal(fhirPatient.birthDate, "1979-06-14");
    });

    it("produces the same ids for the same record, and different ones for others", () => {
        const again = buildPrescriptionRecord(prescription, { ...context, generatedAt: new Date() });
        assert.deepEqual(
            again.entry.map((e) => e.fullUrl),
            bundle.entry.map((e) => e.fullUrl)
        );

        const other = buildPrescriptionRecord({ ...prescription, _id: oid(99) }, context);
        assert.notEqual(other.id, bundle.id);
    });

    it("never contains internal database ids", () => {
        assert.doesNotMatch(JSON.stringify(bundle), /[0-9a-f]{24}/);
    });
});

describe("FHIR DiagnosticReportRecord", () => {
    const bundle = buildDiagnosticReportRecord(report, context);

    it("is valid, with DiagnosticReport and DocumentReference in the section", () => {
        assertValid(bundle);
        const doc = composition(bundle);
        assert.deepEqual(doc.meta.profile, [PROFILES.DiagnosticReportRecord]);
        assert.equal(doc.type.coding[0].code, "721981007");
        assert.deepEqual(doc.section[0].entry.map((e) => e.type), ["DiagnosticReport", "DocumentReference"]);
        // Uploaded by the patient: the patient is the author.
        assert.equal(resolve(bundle, doc.author[0]).resourceType, "Patient");
    });

    it("maps lab values to LOINC-coded Observations with UCUM units and ranges", () => {
        const [diagnosticReport] = resources(bundle, "DiagnosticReport");
        assert.deepEqual(diagnosticReport.meta.profile, [PROFILES.DiagnosticReportLab]);
        assert.equal(diagnosticReport.status, "final");

        const observations = resources(bundle, "Observation");
        // The value not found in the source text is left out.
        assert.equal(observations.length, 5);
        assert.equal(diagnosticReport.result.length, 5);
        assert.ok(!observations.some((o) => o.code.text === "Guessed value"));

        const hb = observations.find((o) => o.code.text === "Hemoglobin");
        assert.deepEqual(hb.code.coding, [{ system: "http://loinc.org", code: "718-7", display: "Hemoglobin [Mass/volume] in Blood" }]);
        assert.deepEqual(hb.valueQuantity, { value: 11.4, unit: "g/dL", system: "http://unitsofmeasure.org", code: "g/dL" });
        assert.equal(hb.referenceRange[0].low.value, 12);
        assert.equal(hb.referenceRange[0].high.value, 15);
        assert.equal(hb.referenceRange[0].text, "12.0 - 15.0");
        assert.equal(hb.interpretation[0].coding[0].code, "L");
        assert.equal(hb.status, "final"); // confirmed by the patient

        const a1c = observations.find((o) => o.code.text === "HbA1c");
        assert.equal(a1c.code.coding[0].code, "4548-4");
        assert.equal(a1c.interpretation[0].coding[0].code, "H");
        assert.equal(a1c.status, "preliminary"); // not yet confirmed
        assert.match(a1c.note[0].text, /not yet confirmed/);

        const platelets = observations.find((o) => o.code.text === "Platelets");
        assert.equal(platelets.valueQuantity.code, "10*5/uL");
        assert.equal(platelets.interpretation[0].coding[0].code, "N");

        const mystery = observations.find((o) => o.code.text === "Mystery marker");
        assert.equal(mystery.code.coding, undefined);
        assert.deepEqual(mystery.valueQuantity, { value: 3, unit: "zz" });
        assert.equal(mystery.interpretation, undefined);

        const text = observations.find((o) => o.code.text === "Blood group");
        assert.equal(text.valueString, "B positive");
    });

    it("describes the uploaded file without exposing our download path", () => {
        const [documentReference] = resources(bundle, "DocumentReference");
        const attachment = documentReference.content[0].attachment;
        assert.equal(attachment.contentType, "application/pdf");
        assert.equal(attachment.title, "blood.pdf");
        assert.equal(attachment.size, 1234);
        assert.equal(attachment.url, undefined);
        assert.equal(documentReference.type.coding[0].code, "4241000179101");
    });

    it("exports an unanalysed scan as a DocumentReference only", () => {
        const scan = buildDiagnosticReportRecord(
            { ...report, _id: oid(30), reportType: "X_RAY", source: "LINK", fileUrl: "https://lab.example.com/x.pdf", analysis: { status: "NOT_REQUESTED" } },
            context
        );
        assertValid(scan);
        assert.equal(resources(scan, "DiagnosticReport").length, 0);
        assert.equal(resources(scan, "DocumentReference")[0].content[0].attachment.url, "https://lab.example.com/x.pdf");
        assert.equal(composition(scan).section[0].title, "Imaging report");
    });
});

describe("FHIR OPConsultRecord", () => {
    const bundle = buildOPConsultRecord(appointment, context);

    it("is valid with chief complaint, medications and doctor's notes", () => {
        assertValid(bundle);
        const doc = composition(bundle);
        assert.deepEqual(doc.meta.profile, [PROFILES.OPConsultRecord]);
        assert.equal(doc.type.coding[0].code, "371530004");

        const complaints = doc.section.find((s) => s.title === "Chief complaints");
        assert.equal(complaints.code.coding[0].code, "422843007");
        assert.equal(resolve(bundle, complaints.entry[0]).code.text, "Chest discomfort on exertion");

        const medications = doc.section.find((s) => s.title === "Medications");
        assert.equal(medications.code.coding[0].code, "721912009");
        assert.equal(medications.entry.length, 3);

        const notes = doc.section.find((s) => s.title === "Doctor's notes");
        assert.match(notes.text.div, /^<div xmlns="http:\/\/www.w3.org\/1999\/xhtml">/);
        assert.match(notes.text.div, /&lt;Advised&gt;/); // escaped
    });

    it("has a finished ambulatory Encounter referenced by the Composition", () => {
        const [encounter] = resources(bundle, "Encounter");
        assert.equal(encounter.status, "finished");
        assert.equal(encounter.class.code, "AMB");
        assert.equal(resolve(bundle, composition(bundle).encounter), encounter);
    });

    it("reuses the prescription's MedicationRequest ids", () => {
        const fromPrescription = buildPrescriptionRecord(prescription, context);
        const ids = (b) => resources(b, "MedicationRequest").map((r) => r.id).sort();
        assert.deepEqual(ids(bundle), ids(fromPrescription));
    });

    it("still forms a valid document when the visit has no details", () => {
        const bare = buildOPConsultRecord(
            { ...appointment, _id: oid(31), reason: undefined, doctorNotes: undefined, prescription: undefined },
            context
        );
        assertValid(bare);
        assert.equal(composition(bare).section[0].title, "Consultation");
    });
});

describe("FHIR WellnessRecord", () => {
    const bundle = buildWellnessRecord(vitals, {
        ...context,
        from: new Date("2026-10-06T00:00:00Z"),
        to: GENERATED_AT,
    });
    const observation = (code) =>
        resources(bundle, "Observation").find((o) => o.code.coding[0].code === code);

    it("is valid and groups readings into the IG's titled sections", () => {
        assertValid(bundle);
        const doc = composition(bundle);
        assert.deepEqual(doc.meta.profile, [PROFILES.WellnessRecord]);
        assert.deepEqual(doc.type, { text: "Wellness Record" });
        assert.deepEqual(
            doc.section.map((s) => [s.title, s.entry.length]),
            [["Vital Signs", 5], ["Body Measurement", 1], ["Physical Activity", 1], ["Other Observations", 1]]
        );
    });

    it("uses LOINC vital-sign codes and UCUM units", () => {
        assert.deepEqual(observation("8867-4").valueQuantity, { value: 76, unit: "beats/minute", system: "http://unitsofmeasure.org", code: "/min" });
        assert.ok(observation("8867-4").meta.profile.includes(PROFILES.ObservationVitalSigns));
        assert.equal(observation("8867-4").category[0].coding[0].code, "vital-signs");
        assert.deepEqual(observation("59408-5").code.coding.map((c) => c.code), ["59408-5", "2708-6"]);
        assert.equal(observation("8310-5").valueQuantity.code, "Cel");
        assert.equal(observation("9279-1").valueQuantity.value, 16);
        assert.ok(observation("29463-7").meta.profile.includes(PROFILES.ObservationBodyMeasurement));
        assert.ok(observation("55423-8").meta.profile.includes(PROFILES.ObservationPhysicalActivity));
        assert.equal(observation("2339-0").valueQuantity.code, "mg/dL");
    });

    it("represents blood pressure as a panel with systolic and diastolic components", () => {
        const bp = observation("85354-9");
        assert.equal(bp.valueQuantity, undefined);
        assert.deepEqual(
            bp.component.map((c) => [c.code.coding[0].code, c.valueQuantity.value, c.valueQuantity.code]),
            [["8480-6", 132, "mm[Hg]"], ["8462-4", 84, "mm[Hg]"]]
        );
    });

    it("labels wearable readings as not clinical-grade", () => {
        assert.match(observation("8867-4").note[0].text, /not clinical-grade/);
        assert.equal(observation("8867-4").device.display, "Galaxy Watch 6");
    });

    it("has a valid empty document when there are no readings", () => {
        assertValid(buildWellnessRecord([], context));
    });
});

describe("Patient detail and ABHA in exports", () => {
    it("omits demographics and ABHA for minimal detail", () => {
        const bundle = buildPrescriptionRecord(prescription, { ...context, patientDetail: "minimal" });
        const [fhirPatient] = resources(bundle, "Patient");
        assert.equal(fhirPatient.gender, undefined);
        assert.equal(fhirPatient.birthDate, undefined);
        assert.equal(fhirPatient.identifier.length, 1);
        assert.equal(fhirPatient.name[0].text, "Asha Reddy");
    });

    it("never exports an unverified (manually entered) ABHA number", () => {
        const manual = { ...patient, abha: { number: "91-9999-9999-9999", verified: false, linkedVia: "MANUAL" } };
        const bundle = buildPrescriptionRecord(prescription, { ...context, patient: manual });
        assert.doesNotMatch(JSON.stringify(bundle), /91-9999-9999-9999/);
    });
});

describe("Collection wrapper and validator", () => {
    it("wraps document bundles in a collection", () => {
        const documents = [buildPrescriptionRecord(prescription, context), buildOPConsultRecord(appointment, context)];
        const collection = buildCollection(documents, { key: "k", generatedAt: GENERATED_AT });
        assert.equal(collection.type, "collection");
        assert.equal(collection.entry.length, 2);
        assert.equal(collection.entry[0].fullUrl, `urn:uuid:${documents[0].id}`);
    });

    it("detects dangling references and missing profiles", () => {
        const bundle = buildPrescriptionRecord(prescription, context);
        const broken = JSON.parse(JSON.stringify(bundle));
        broken.entry = broken.entry.filter((e) => e.resource.resourceType !== "Condition");
        broken.entry[1].resource.meta = {};
        const errors = validateDocumentBundle(broken);
        assert.ok(errors.some((e) => /does not resolve/.test(e)));
        assert.ok(errors.some((e) => /meta.profile/.test(e)));
    });
});

describe("Prescription text parsing", () => {
    it("reads common Indian frequency notations", () => {
        assert.deepEqual(parseFrequency("BD"), { frequency: 2, period: 1, periodUnit: "d" });
        assert.deepEqual(parseFrequency("TDS after food"), { frequency: 3, period: 1, periodUnit: "d" });
        assert.deepEqual(parseFrequency("every 8 hours"), { frequency: 1, period: 8, periodUnit: "h" });
        assert.deepEqual(parseFrequency("1-1-1"), { frequency: 3, period: 1, periodUnit: "d", when: ["MORN", "AFT", "NIGHT"] });
        assert.deepEqual(parseFrequency("0-0-1"), { frequency: 1, period: 1, periodUnit: "d", when: ["NIGHT"] });
        assert.deepEqual(parseFrequency("At bedtime"), { frequency: 1, period: 1, periodUnit: "d", when: ["NIGHT"] });
        assert.deepEqual(parseFrequency("PRN"), { asNeeded: true });
        assert.equal(parseFrequency("as advised"), null);
    });

    it("reads durations and doses, and leaves unclear text alone", () => {
        assert.equal(parseDuration("3 months").code, "mo");
        assert.equal(parseDuration("until review"), null);
        assert.equal(parseDose("1 tablet").code, undefined);
        assert.equal(parseDose("10 mcg").code, "ug");
        assert.equal(parseDose("half tablet"), null);
    });

    it("maps lab units to UCUM", () => {
        assert.equal(ucumFor("µIU/mL"), "u[IU]/mL");
        assert.equal(ucumFor("mEq/L"), "meq/L");
        assert.equal(ucumFor("cells/cumm"), "/uL");
        assert.equal(ucumFor("bananas"), null);
    });
});
