// Pure functions that turn our records into FHIR R4 document Bundles shaped
// to the NRCeS ABDM profiles (see fhir.codes.js for sources). No database
// access here: callers pass plain objects (populated where noted), so the
// mappers are easy to test and reuse for ABDM data push later.
//
// Each document Bundle is self-contained: every reference inside it is a
// urn:uuid that resolves to an entry in the same Bundle, and Composition is
// the first entry, as FHIR document Bundles require.
const {
    PROFILES,
    SYSTEMS,
    COMPOSITION_TYPES,
    OP_SECTIONS,
    REPORT_DOCUMENT_TYPES,
    LAB_REPORT_TYPES,
    IMAGING_REPORT_TYPES,
    LAB_LOINC,
    ucumFor,
    VITAL_CODING,
    BP_COMPONENTS,
    WELLNESS_SECTIONS,
    INTERPRETATION,
} = require("./fhir.codes");
const { stableUuid, urn } = require("./fhir.ids");

// ---------- Small helpers ----------

const idOf = (value) => String(value?._id ?? value ?? "");

const iso = (value) => (value ? new Date(value).toISOString() : undefined);

const isoDate = (value) => (value ? new Date(value).toISOString().slice(0, 10) : undefined);

// Drops undefined, null, empty strings and empty arrays/objects, so the
// output never carries elements FHIR would reject as empty.
const compact = (value) => {
    if (Array.isArray(value)) {
        const items = value.map(compact).filter((item) => item !== undefined);
        return items.length ? items : undefined;
    }

    if (value && typeof value === "object" && !(value instanceof Date)) {
        const entries = Object.entries(value)
            .map(([key, item]) => [key, compact(item)])
            .filter(([, item]) => item !== undefined);
        return entries.length ? Object.fromEntries(entries) : undefined;
    }

    if (value === null || value === undefined || value === "") {
        return undefined;
    }

    return value;
};

const escapeHtml = (text) =>
    String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

// FHIR narrative: XHTML in a div with the XHTML namespace.
const narrative = (paragraphs) => ({
    status: "generated",
    div: `<div xmlns="http://www.w3.org/1999/xhtml">${paragraphs
        .filter(Boolean)
        .map((p) => `<p>${escapeHtml(p)}</p>`)
        .join("")}</div>`,
});

const ref = (resource, display) =>
    compact({ reference: urn(resource.id), type: resource.resourceType, display });

const coding = ({ system, code, display }) => ({ system, code, display });

const humanize = (value) =>
    String(value || "")
        .toLowerCase()
        .replace(/_/g, " ")
        .replace(/^\w/, (c) => c.toUpperCase());

const quantity = (value, unitText, ucum) =>
    compact({
        value,
        unit: unitText || ucum || undefined,
        system: ucum ? SYSTEMS.ucum : undefined,
        code: ucum || undefined,
    });

// ---------- Shared resources ----------

const GENDER = { MALE: "male", FEMALE: "female", OTHER: "other" };

// detail "full" includes demographics and verified ABHA identifiers;
// "minimal" (a doctor without PROFILE consent) has the name only.
const patientResource = (patient, { detail = "full" } = {}) => {
    const id = stableUuid("Patient", idOf(patient));
    const full = detail === "full";
    const abha = patient.abha || {};

    const identifier = [
        {
            type: { coding: [{ system: SYSTEMS.v20203, code: "MR", display: "Medical record number" }] },
            system: SYSTEMS.localPatient,
            value: id,
        },
    ];

    // Unverified (manually typed) ABHA numbers are never exported: a wrong
    // number would attach these records to someone else's health ID.
    if (full && abha.verified && abha.number) {
        identifier.push({
            type: { coding: [{ system: SYSTEMS.v20203, code: "MR", display: "Medical record number" }] },
            system: SYSTEMS.abhaNumber,
            value: abha.number,
        });
    }

    return compact({
        resourceType: "Patient",
        id,
        meta: { profile: [PROFILES.Patient] },
        identifier,
        name: [{ text: patient.name || "Unknown" }],
        gender: full ? GENDER[patient.gender] : undefined,
        birthDate: full ? isoDate(patient.dateOfBirth) : undefined,
    });
};

const practitionerResource = (doctor) => {
    const identifier = [];

    if (doctor.hprId) {
        identifier.push({
            type: { coding: [{ system: SYSTEMS.v20203, code: "MD", display: "Medical License number" }] },
            system: SYSTEMS.hpr,
            value: doctor.hprId,
        });
    }

    if (doctor.licenseNumber) {
        identifier.push({
            type: { coding: [{ system: SYSTEMS.v20203, code: "MD", display: "Medical License number" }] },
            system: SYSTEMS.medicalCouncil,
            value: doctor.licenseNumber,
        });
    }

    return compact({
        resourceType: "Practitioner",
        id: stableUuid("Practitioner", idOf(doctor)),
        meta: { profile: [PROFILES.Practitioner] },
        identifier,
        name: [{ text: doctor.name || "Doctor" }],
        qualification: doctor.qualification ? [{ code: { text: doctor.qualification } }] : undefined,
    });
};

const organizationResource = (hospital) => {
    const identifier = [];

    if (hospital.hfrId) {
        identifier.push({
            type: { coding: [{ system: SYSTEMS.v20203, code: "PRN", display: "Provider number" }] },
            system: SYSTEMS.hfr,
            value: hospital.hfrId,
        });
    }

    if (hospital.registrationNumber) {
        identifier.push({
            type: { coding: [{ system: SYSTEMS.v20203, code: "PRN", display: "Provider number" }] },
            system: SYSTEMS.facilityRegistration,
            value: hospital.registrationNumber,
        });
    }

    const address = hospital.address || {};

    return compact({
        resourceType: "Organization",
        id: stableUuid("Organization", idOf(hospital)),
        meta: { profile: [PROFILES.Organization] },
        identifier,
        name: hospital.hospitalName || "Hospital",
        telecom: [
            hospital.phone && { system: "phone", value: hospital.phone, use: "work" },
            hospital.email && { system: "email", value: hospital.email, use: "work" },
        ].filter(Boolean),
        address: [
            {
                line: address.street ? [address.street] : undefined,
                city: address.city,
                state: address.state,
                postalCode: address.postalCode,
                country: address.country,
            },
        ],
    });
};

// Wraps resources (Composition first) in an NRCeS DocumentBundle.
const documentBundle = (key, composition, resources, generatedAt) => {
    const id = stableUuid("Bundle", key);
    const unique = new Map();

    [composition, ...resources].forEach((resource) => {
        if (resource && !unique.has(resource.id)) unique.set(resource.id, resource);
    });

    return {
        resourceType: "Bundle",
        id,
        meta: { lastUpdated: iso(generatedAt), profile: [PROFILES.DocumentBundle] },
        identifier: { system: SYSTEMS.localDocument, value: id },
        type: "document",
        timestamp: iso(generatedAt),
        entry: [...unique.values()].map((resource) => ({
            fullUrl: urn(resource.id),
            resource,
        })),
    };
};

const composition = ({ key, profile, type, title, date, subject, author, custodian, encounter, sections }) =>
    compact({
        resourceType: "Composition",
        id: stableUuid("Composition", key),
        meta: { profile: [profile] },
        language: "en-IN",
        identifier: { system: SYSTEMS.localDocument, value: stableUuid("Composition", key) },
        status: "final",
        type,
        subject: ref(subject, subject.name?.[0]?.text),
        encounter: encounter ? ref(encounter) : undefined,
        date: iso(date),
        author: author.map((resource) => ref(resource, resource.name?.[0]?.text || resource.name)),
        title,
        custodian: custodian ? ref(custodian, custodian.name) : undefined,
        section: sections,
    });

// ---------- Medication requests ----------

// Indian prescriptions use words ("Twice daily"), Latin abbreviations (BD,
// TDS) and slot notation ("1-0-1"). Anything we can't read is kept as text
// only, which is always present.
const parseFrequency = (text) => {
    const value = String(text || "").trim().toLowerCase();

    if (!value) return null;

    const slots = value.match(/^([0-9½]+)\s*-\s*([0-9½]+)\s*-\s*([0-9½]+)(?:\s*-\s*([0-9½]+))?$/);

    if (slots) {
        const when = slots[4] !== undefined
            ? ["MORN", "AFT", "EVE", "NIGHT"]
            : ["MORN", "AFT", "NIGHT"];
        const taken = slots.slice(1).filter((s) => s !== undefined);
        const active = when.filter((_, i) => taken[i] && taken[i] !== "0");

        return active.length ? { frequency: active.length, period: 1, periodUnit: "d", when: active } : null;
    }

    if (/\b(sos|prn|as needed|when required|if needed)\b/.test(value)) return { asNeeded: true };

    const everyHours = value.match(/\b(?:every|q)\s*(\d+)\s*(?:h|hr|hrs|hours?)\b/);

    if (everyHours) return { frequency: 1, period: Number(everyHours[1]), periodUnit: "h" };

    if (/\b(qid|qds|four times)\b/.test(value)) return { frequency: 4, period: 1, periodUnit: "d" };
    if (/\b(tds|tid|thrice|three times)\b/.test(value)) return { frequency: 3, period: 1, periodUnit: "d" };
    if (/\b(bd|bid|twice|two times)\b/.test(value)) return { frequency: 2, period: 1, periodUnit: "d" };
    if (/\b(weekly|once a week|once weekly)\b/.test(value)) return { frequency: 1, period: 1, periodUnit: "wk" };
    if (/\b(hs|at night|bedtime)\b/.test(value)) return { frequency: 1, period: 1, periodUnit: "d", when: ["NIGHT"] };
    if (/\b(od|qd|once|daily|every day|a day)\b/.test(value)) return { frequency: 1, period: 1, periodUnit: "d" };

    return null;
};

const DURATION_UNITS = [
    [/^(d|day|days)$/, "d", "days"],
    [/^(w|wk|wks|week|weeks)$/, "wk", "weeks"],
    [/^(m|mo|month|months)$/, "mo", "months"],
];

const parseDuration = (text) => {
    const match = String(text || "").trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*([a-z]+)$/);

    if (!match) return null;

    const unit = DURATION_UNITS.find(([pattern]) => pattern.test(match[2]));

    return unit ? { value: Number(match[1]), unit: unit[2], system: SYSTEMS.ucum, code: unit[1] } : null;
};

const DOSE_UCUM = { mg: "mg", g: "g", mcg: "ug", ug: "ug", ml: "mL", iu: "[IU]" };

const parseDose = (text) => {
    const match = String(text || "").trim().match(/^(\d+(?:\.\d+)?)\s*([a-zA-Zµ]+)$/);

    if (!match) return null;

    const unit = match[2].toLowerCase().replace("µ", "u");

    return quantity(Number(match[1]), match[2], DOSE_UCUM[unit]);
};

const MED_STATUS = { ACTIVE: "active", COMPLETED: "completed", CANCELLED: "cancelled" };

const dosageText = (medicine) =>
    [
        medicine.dosage,
        medicine.frequency,
        medicine.duration && `for ${medicine.duration}`,
        medicine.route && `(${medicine.route})`,
    ]
        .filter(Boolean)
        .join(", ") + (medicine.instructions ? `. ${medicine.instructions}` : "");

const medicationRequestResources = (prescription, { patient, practitioner, condition }) =>
    (prescription.medicines || []).map((medicine, index) => {
        const frequency = parseFrequency(medicine.frequency);
        const duration = parseDuration(medicine.duration);
        const dose = parseDose(medicine.dosage);
        const repeat = frequency && !frequency.asNeeded
            ? {
                frequency: frequency.frequency,
                period: frequency.period,
                periodUnit: frequency.periodUnit,
                when: frequency.when,
                boundsDuration: duration || undefined,
            }
            : duration
                ? { boundsDuration: duration }
                : undefined;

        return compact({
            resourceType: "MedicationRequest",
            id: stableUuid("MedicationRequest", idOf(prescription), medicine._id ? idOf(medicine) : index),
            meta: { profile: [PROFILES.MedicationRequest] },
            status: MED_STATUS[prescription.status] || "active",
            intent: "order",
            medicationCodeableConcept: { text: medicine.name },
            subject: ref(patient, patient.name?.[0]?.text),
            authoredOn: iso(prescription.prescriptionDate),
            requester: ref(practitioner, practitioner.name?.[0]?.text),
            reasonReference: condition ? [ref(condition)] : undefined,
            dosageInstruction: [
                {
                    sequence: 1,
                    text: dosageText(medicine),
                    additionalInstruction: medicine.instructions ? [{ text: medicine.instructions }] : undefined,
                    timing: repeat ? { repeat, code: medicine.frequency ? { text: medicine.frequency } : undefined } : undefined,
                    asNeededBoolean: frequency?.asNeeded ? true : undefined,
                    route: medicine.route ? { text: medicine.route } : undefined,
                    doseAndRate: dose ? [{ doseQuantity: dose }] : undefined,
                },
            ],
        });
    });

const diagnosisCondition = (prescription, { patient, practitioner }) =>
    prescription.diagnosis
        ? compact({
            resourceType: "Condition",
            id: stableUuid("Condition", "diagnosis", idOf(prescription)),
            meta: { profile: [PROFILES.Condition] },
            clinicalStatus: {
                coding: [{ system: SYSTEMS.conditionClinical, code: "active", display: "Active" }],
            },
            category: [
                {
                    coding: [{ system: SYSTEMS.conditionCategory, code: "encounter-diagnosis", display: "Encounter Diagnosis" }],
                },
            ],
            code: { text: prescription.diagnosis },
            subject: ref(patient, patient.name?.[0]?.text),
            recordedDate: iso(prescription.prescriptionDate),
            recorder: ref(practitioner, practitioner.name?.[0]?.text),
        })
        : null;

// ---------- PrescriptionRecord ----------

// prescription: Prescription with `doctor` ({ _id, name, qualification,
// licenseNumber, hprId }) and `hospital` (Hospital fields) attached.
const buildPrescriptionRecord = (prescription, { patient: patientData, patientDetail, generatedAt = new Date() }) => {
    const patient = patientResource(patientData, { detail: patientDetail });
    const practitioner = practitionerResource(prescription.doctor || {});
    const organization = prescription.hospital ? organizationResource(prescription.hospital) : null;
    const condition = diagnosisCondition(prescription, { patient, practitioner });
    const medicationRequests = medicationRequestResources(prescription, { patient, practitioner, condition });
    const key = `PrescriptionRecord:${idOf(prescription)}`;

    const doc = composition({
        key,
        profile: PROFILES.PrescriptionRecord,
        type: { coding: [coding(COMPOSITION_TYPES.prescription)], text: "Prescription record" },
        title: "Prescription record",
        date: prescription.prescriptionDate,
        subject: patient,
        author: [practitioner],
        custodian: organization,
        sections: [
            {
                title: "Prescription record",
                code: { coding: [coding(COMPOSITION_TYPES.prescription)] },
                text: narrative([
                    prescription.diagnosis && `Diagnosis: ${prescription.diagnosis}`,
                    ...(prescription.medicines || []).map((m) => `${m.name}: ${dosageText(m)}`),
                    prescription.generalInstructions && `Advice: ${prescription.generalInstructions}`,
                ]),
                entry: medicationRequests.map((resource) => ref(resource)),
            },
        ],
    });

    return documentBundle(
        key,
        doc,
        [patient, practitioner, organization, condition, ...medicationRequests],
        generatedAt
    );
};

// ---------- DiagnosticReportRecord ----------

const labObservation = (report, result, index, { patient }) => {
    const loinc = result.code ? LAB_LOINC[result.code] : null;
    const ucum = ucumFor(result.unit);
    const hasRange = typeof result.referenceMin === "number" || typeof result.referenceMax === "number";
    const interpretation = INTERPRETATION[result.flag];
    const confirmed = Boolean(result.confirmedByPatient);

    return compact({
        resourceType: "Observation",
        id: stableUuid("Observation", "lab", idOf(report), index, result.code || result.name),
        meta: { profile: [PROFILES.Observation] },
        status: confirmed ? "final" : "preliminary",
        category: [
            { coding: [{ system: SYSTEMS.obsCategory, code: "laboratory", display: "Laboratory" }] },
        ],
        code: {
            coding: loinc ? [{ system: SYSTEMS.loinc, code: loinc.code, display: loinc.display }] : undefined,
            text: result.displayName || result.name,
        },
        subject: ref(patient, patient.name?.[0]?.text),
        effectiveDateTime: iso(report.reportDate),
        valueQuantity: typeof result.value === "number" ? quantity(result.value, result.unit, ucum) : undefined,
        valueString: typeof result.value !== "number" ? result.valueText : undefined,
        interpretation: interpretation
            ? [{ coding: [{ system: SYSTEMS.interpretation, code: interpretation.code, display: interpretation.display }] }]
            : undefined,
        referenceRange: hasRange || result.referenceText
            ? [
                {
                    low: typeof result.referenceMin === "number" ? quantity(result.referenceMin, result.unit, ucum) : undefined,
                    high: typeof result.referenceMax === "number" ? quantity(result.referenceMax, result.unit, ucum) : undefined,
                    text: result.referenceText,
                },
            ]
            : undefined,
        note: [
            {
                text: confirmed
                    ? "Read automatically from the uploaded lab report and confirmed by the patient."
                    : "Read automatically from the uploaded lab report; not yet confirmed by the patient. Check against the original document.",
            },
        ],
    });
};

const isWebUrl = (value) => typeof value === "string" && /^https?:\/\//i.test(value);

const reportDocumentType = (reportType) => {
    if (LAB_REPORT_TYPES.has(reportType)) return REPORT_DOCUMENT_TYPES.lab;
    if (IMAGING_REPORT_TYPES.has(reportType)) return REPORT_DOCUMENT_TYPES.imaging;
    return null;
};

// report: Report with optional `doctor` and `hospital` attached. Lab values
// are exported only when analysis is complete, and only values that were
// found in the document text (verifiedInSource), never guessed ones.
const buildDiagnosticReportRecord = (report, { patient: patientData, patientDetail, generatedAt = new Date() }) => {
    const patient = patientResource(patientData, { detail: patientDetail });
    const practitioner = report.doctor ? practitionerResource(report.doctor) : null;
    const organization = report.hospital ? organizationResource(report.hospital) : null;
    const docType = reportDocumentType(report.reportType);
    const key = `DiagnosticReportRecord:${idOf(report)}`;

    const documentReference = compact({
        resourceType: "DocumentReference",
        id: stableUuid("DocumentReference", idOf(report)),
        meta: { profile: [PROFILES.DocumentReference] },
        status: "current",
        docStatus: "final",
        type: { coding: docType ? [coding(docType)] : undefined, text: humanize(report.reportType) },
        subject: ref(patient, patient.name?.[0]?.text),
        date: iso(report.createdAt || report.reportDate),
        description: report.title,
        content: [
            {
                // File bytes are not embedded; see docs/ABDM_INTEGRATION.md
                // (data push must inline them as base64).
                attachment: {
                    contentType: report.fileType,
                    url: report.source === "LINK" && isWebUrl(report.fileUrl) ? report.fileUrl : undefined,
                    size: typeof report.fileSize === "number" ? report.fileSize : undefined,
                    title: report.fileName || report.title,
                    creation: iso(report.reportDate),
                },
            },
        ],
    });

    const results = report.analysis?.status === "COMPLETED"
        ? (report.analysis.labResults || []).filter((result) => result.verifiedInSource !== false)
        : [];

    const observations = results.map((result, index) => labObservation(report, result, index, { patient }));

    const diagnosticReport = observations.length
        ? compact({
            resourceType: "DiagnosticReport",
            id: stableUuid("DiagnosticReport", idOf(report)),
            meta: { profile: [PROFILES.DiagnosticReportLab] },
            status: "final",
            category: [{ coding: [{ system: SYSTEMS.v20074, code: "LAB", display: "Laboratory" }] }],
            code: {
                coding: [{ system: SYSTEMS.loinc, code: "11502-2", display: "Laboratory report" }],
                text: report.title,
            },
            subject: ref(patient, patient.name?.[0]?.text),
            effectiveDateTime: iso(report.reportDate),
            issued: iso(report.analysis.analyzedAt || report.updatedAt || report.reportDate),
            performer: organization ? [ref(organization, organization.name)] : undefined,
            result: observations.map((observation) => ref(observation, observation.code.text)),
        })
        : null;

    const doc = composition({
        key,
        profile: PROFILES.DiagnosticReportRecord,
        type: { coding: [coding(COMPOSITION_TYPES.diagnosticReport)], text: "Diagnostic Report" },
        title: report.title || "Diagnostic report",
        date: report.reportDate,
        subject: patient,
        // Uploaded by the patient unless a doctor is attached.
        author: [practitioner || patient],
        custodian: organization,
        sections: [
            {
                title: docType === REPORT_DOCUMENT_TYPES.imaging ? "Imaging report" : humanize(report.reportType),
                code: docType ? { coding: [coding(docType)] } : undefined,
                entry: [diagnosticReport, documentReference].filter(Boolean).map((resource) => ref(resource)),
            },
        ],
    });

    return documentBundle(
        key,
        doc,
        [patient, practitioner, organization, diagnosticReport, ...observations, documentReference],
        generatedAt
    );
};

// ---------- OPConsultRecord ----------

// appointment: a COMPLETED Appointment with `doctor`, `hospital` and an
// optional `prescription` (same shape as for buildPrescriptionRecord).
const buildOPConsultRecord = (appointment, { patient: patientData, patientDetail, generatedAt = new Date() }) => {
    const patient = patientResource(patientData, { detail: patientDetail });
    const practitioner = practitionerResource(appointment.doctor || {});
    const organization = appointment.hospital ? organizationResource(appointment.hospital) : null;
    const key = `OPConsultRecord:${idOf(appointment)}`;

    const encounter = compact({
        resourceType: "Encounter",
        id: stableUuid("Encounter", idOf(appointment)),
        meta: { profile: [PROFILES.Encounter] },
        status: "finished",
        class: { system: SYSTEMS.actCode, code: "AMB", display: "ambulatory" },
        subject: ref(patient, patient.name?.[0]?.text),
        participant: [{ individual: ref(practitioner, practitioner.name?.[0]?.text) }],
        period: { start: iso(appointment.appointmentDate) },
        reasonCode: appointment.reason ? [{ text: appointment.reason }] : undefined,
        serviceProvider: organization ? ref(organization, organization.name) : undefined,
    });

    const chiefComplaint = appointment.reason
        ? compact({
            resourceType: "Condition",
            id: stableUuid("Condition", "chief-complaint", idOf(appointment)),
            meta: { profile: [PROFILES.Condition] },
            clinicalStatus: {
                coding: [{ system: SYSTEMS.conditionClinical, code: "active", display: "Active" }],
            },
            category: [
                {
                    coding: [{ system: SYSTEMS.conditionCategory, code: "problem-list-item", display: "Problem List Item" }],
                },
            ],
            code: { text: appointment.reason },
            subject: ref(patient, patient.name?.[0]?.text),
            encounter: ref(encounter),
            recordedDate: iso(appointment.appointmentDate),
        })
        : null;

    const prescription = appointment.prescription;
    const condition = prescription ? diagnosisCondition(prescription, { patient, practitioner }) : null;
    const medications = prescription
        ? medicationRequestResources(prescription, { patient, practitioner, condition })
        : [];

    const sections = [
        chiefComplaint && {
            title: "Chief complaints",
            code: { coding: [coding(OP_SECTIONS.chiefComplaints)] },
            entry: [ref(chiefComplaint)],
        },
        medications.length && {
            title: "Medications",
            code: { coding: [coding(OP_SECTIONS.medications)] },
            entry: medications.map((resource) => ref(resource)),
        },
        appointment.doctorNotes && {
            title: "Doctor's notes",
            text: narrative([appointment.doctorNotes]),
        },
    ].filter(Boolean);

    // A Composition needs at least one section; say plainly that the visit
    // had no recorded details rather than inventing any.
    if (!sections.length) {
        sections.push({ title: "Consultation", text: narrative(["Consultation completed. No notes were recorded."]) });
    }

    const doc = composition({
        key,
        profile: PROFILES.OPConsultRecord,
        type: { coding: [coding(COMPOSITION_TYPES.opConsult)], text: "OP Consult Record" },
        title: "Consultation report",
        date: appointment.appointmentDate,
        subject: patient,
        author: [practitioner],
        custodian: organization,
        encounter,
        sections,
    });

    return documentBundle(
        key,
        doc,
        [patient, practitioner, organization, encounter, chiefComplaint, condition, ...medications],
        generatedAt
    );
};

// ---------- WellnessRecord ----------

const SOURCE_LABEL = {
    WEARABLE: "Consumer wearable (not clinical-grade)",
    CLINICAL_DEVICE: "Home medical device",
    MANUAL: "Entered by the patient",
    LAB: "Laboratory",
};

const OTHER_CATEGORY = { BLOOD_GLUCOSE: "laboratory", HRV: "vital-signs", SLEEP: "activity" };

const CATEGORY_DISPLAY = {
    "vital-signs": "Vital Signs",
    activity: "Activity",
    laboratory: "Laboratory",
};

const vitalObservation = (vital, { patient }) => {
    const spec = VITAL_CODING[vital.type];

    if (!spec) return null;

    const section = WELLNESS_SECTIONS[spec.section];
    const category = section.category || OTHER_CATEGORY[vital.type];
    const codings = [{ system: SYSTEMS.loinc, code: spec.loinc, display: spec.display }];

    if (spec.extraLoinc) {
        codings.push({ system: SYSTEMS.loinc, ...spec.extraLoinc });
    }

    const isBp = vital.type === "BLOOD_PRESSURE";
    const value = (number) => quantity(number, spec.unit, spec.ucum);
    const source = vital.source || {};

    return compact({
        resourceType: "Observation",
        id: stableUuid("Observation", "vital", idOf(vital)),
        meta: { profile: [PROFILES.Observation, section.profile].filter(Boolean) },
        status: "final",
        category: category
            ? [{ coding: [{ system: SYSTEMS.obsCategory, code: category, display: CATEGORY_DISPLAY[category] }] }]
            : undefined,
        code: { coding: codings, text: spec.display },
        subject: ref(patient, patient.name?.[0]?.text),
        effectiveDateTime: iso(vital.measuredAt),
        valueQuantity: !isBp && typeof vital.value === "number" ? value(vital.value) : undefined,
        component: isBp
            ? [
                { code: { coding: [{ system: SYSTEMS.loinc, ...BP_COMPONENTS.systolic }] }, valueQuantity: value(vital.systolic) },
                { code: { coding: [{ system: SYSTEMS.loinc, ...BP_COMPONENTS.diastolic }] }, valueQuantity: value(vital.diastolic) },
            ]
            : undefined,
        device: source.device ? { display: source.device } : undefined,
        note: [
            {
                text: [SOURCE_LABEL[source.kind], source.app && `via ${humanize(source.app)}`]
                    .filter(Boolean)
                    .join(" "),
            },
        ],
    });
};

// vitals: Vital documents for one patient. `from`/`to` bound the window the
// caller queried; they make the document id stable for the same window.
const buildWellnessRecord = (vitals, { patient: patientData, patientDetail, from, to, generatedAt = new Date() }) => {
    const patient = patientResource(patientData, { detail: patientDetail });
    const key = `WellnessRecord:${idOf(patientData)}:${isoDate(from) || "start"}:${isoDate(to) || "now"}`;

    const sorted = [...vitals].sort((a, b) => new Date(a.measuredAt) - new Date(b.measuredAt));
    const observations = [];
    const bySection = new Map();

    sorted.forEach((vital) => {
        const observation = vitalObservation(vital, { patient });
        if (!observation) return;
        const { section } = VITAL_CODING[vital.type];
        observations.push(observation);
        if (!bySection.has(section)) bySection.set(section, []);
        bySection.get(section).push(observation);
    });

    const sections = Object.keys(WELLNESS_SECTIONS)
        .filter((name) => bySection.has(name))
        .map((name) => ({
            title: WELLNESS_SECTIONS[name].title,
            entry: bySection.get(name).map((resource) => ref(resource)),
        }));

    if (!sections.length) {
        sections.push({
            title: "Other Observations",
            text: narrative(["No readings were recorded in this period."]),
        });
    }

    const latest = sorted.length ? sorted[sorted.length - 1].measuredAt : generatedAt;

    const doc = composition({
        key,
        profile: PROFILES.WellnessRecord,
        type: { text: "Wellness Record" },
        title: from
            ? `Wellness record ${isoDate(from)} to ${isoDate(to || generatedAt)}`
            : "Wellness record",
        date: latest,
        subject: patient,
        // Patient-generated data: readings come from the patient's own
        // devices or manual entry.
        author: [patient],
        sections,
    });

    return documentBundle(key, doc, [patient, ...observations], generatedAt);
};

// ---------- Collection of documents ----------

// The export API returns one `collection` Bundle holding a document Bundle
// per record, the same unit ABDM uses for care contexts.
const buildCollection = (documents, { key, generatedAt = new Date() }) => ({
    resourceType: "Bundle",
    id: stableUuid("Collection", key, iso(generatedAt)),
    meta: { lastUpdated: iso(generatedAt) },
    type: "collection",
    timestamp: iso(generatedAt),
    entry: documents.map((document) => ({ fullUrl: urn(document.id), resource: document })),
});

module.exports = {
    patientResource,
    practitionerResource,
    organizationResource,
    parseFrequency,
    parseDuration,
    parseDose,
    buildPrescriptionRecord,
    buildDiagnosticReportRecord,
    buildOPConsultRecord,
    buildWellnessRecord,
    buildCollection,
};
