// Terminology and profile URLs used by the FHIR R4 export.
//
// Profiles: NRCeS "FHIR Implementation Guide for ABDM", v6.5.0 (FHIR 4.0.1),
// https://nrces.in/ndhm/fhir/r4/ (checked 5 Nov 2026). Canonical URLs follow
// https://nrces.in/ndhm/fhir/r4/StructureDefinition/<Name>, as used in the
// IG's own example bundles.
//
// Composition types (from the IG's StructureDefinitions and examples):
//   PrescriptionRecord      SNOMED 440545006 "Prescription record" (fixed)
//   DiagnosticReportRecord  SNOMED 721981007 "Diagnostic studies report"
//                           (system fixed; code from IG example)
//   OPConsultRecord         SNOMED 371530004 "Clinical consultation report" (fixed)
//   WellnessRecord          text "Wellness Record" only (as in IG example 01)
//
// LOINC codes: chosen by component/system/scale. loinc.org could not be
// reached from our tooling; only 1521-4 (findacode.com mirror) and 93832-4
// (autoicdapi.com mirror) were confirmed online. `verified: true` marks
// widely used codes we are confident in (including the FHIR R4 core
// vital-signs codes 8867-4, 59408-5, 85354-9, 8480-6, 8462-4, 8310-5,
// 9279-1, 29463-7); `verified: false` marks codes to double-check against
// the LOINC table before ABDM certification.
const NRCES = "https://nrces.in/ndhm/fhir/r4/StructureDefinition";

const PROFILES = {
    DocumentBundle: `${NRCES}/DocumentBundle`,
    PrescriptionRecord: `${NRCES}/PrescriptionRecord`,
    DiagnosticReportRecord: `${NRCES}/DiagnosticReportRecord`,
    OPConsultRecord: `${NRCES}/OPConsultRecord`,
    WellnessRecord: `${NRCES}/WellnessRecord`,
    Patient: `${NRCES}/Patient`,
    Practitioner: `${NRCES}/Practitioner`,
    Organization: `${NRCES}/Organization`,
    Encounter: `${NRCES}/Encounter`,
    MedicationRequest: `${NRCES}/MedicationRequest`,
    Condition: `${NRCES}/Condition`,
    DiagnosticReportLab: `${NRCES}/DiagnosticReportLab`,
    Observation: `${NRCES}/Observation`,
    ObservationVitalSigns: `${NRCES}/ObservationVitalSigns`,
    ObservationBodyMeasurement: `${NRCES}/ObservationBodyMeasurement`,
    ObservationPhysicalActivity: `${NRCES}/ObservationPhysicalActivity`,
    DocumentReference: `${NRCES}/DocumentReference`,
};

const SYSTEMS = {
    snomed: "http://snomed.info/sct",
    loinc: "http://loinc.org",
    ucum: "http://unitsofmeasure.org",
    v20203: "http://terminology.hl7.org/CodeSystem/v2-0203",
    v20074: "http://terminology.hl7.org/CodeSystem/v2-0074",
    obsCategory: "http://terminology.hl7.org/CodeSystem/observation-category",
    interpretation: "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation",
    conditionClinical: "http://terminology.hl7.org/CodeSystem/condition-clinical",
    conditionCategory: "http://terminology.hl7.org/CodeSystem/condition-category",
    actCode: "http://terminology.hl7.org/CodeSystem/v3-ActCode",
    // Identifier namespaces used in the NRCeS IG examples.
    abhaNumber: "https://healthid.ndhm.gov.in",
    hpr: "https://doctor.ndhm.gov.in",
    hfr: "https://facility.ndhm.gov.in",
    // Our own namespaces. Values are pseudonymous (see fhir.ids.js).
    localPatient: "https://arogyamitra.in/fhir/sid/patient",
    localPractitioner: "https://arogyamitra.in/fhir/sid/practitioner",
    localOrganization: "https://arogyamitra.in/fhir/sid/organization",
    localDocument: "https://arogyamitra.in/fhir/sid/document",
    medicalCouncil: "https://arogyamitra.in/fhir/sid/medical-council-registration",
    facilityRegistration: "https://arogyamitra.in/fhir/sid/facility-registration",
};

const COMPOSITION_TYPES = {
    prescription: { system: SYSTEMS.snomed, code: "440545006", display: "Prescription record" },
    diagnosticReport: { system: SYSTEMS.snomed, code: "721981007", display: "Diagnostic studies report" },
    opConsult: { system: SYSTEMS.snomed, code: "371530004", display: "Clinical consultation report" },
};

// OPConsultRecord section codes (fixed by the IG's section slices).
const OP_SECTIONS = {
    chiefComplaints: { system: SYSTEMS.snomed, code: "422843007", display: "Chief complaint section" },
    medications: { system: SYSTEMS.snomed, code: "721912009", display: "Medication summary document" },
};

// DocumentReference.type for uploaded reports. 4241000179101 / 4201000179104
// are SNOMED CT (US extension) document codes of the same family the IG
// uses in its examples (4321000179101 "Hematology report"). [UNVERIFIED that
// they are in the IG's DiagnosticReportType value set.]
const REPORT_DOCUMENT_TYPES = {
    lab: { system: SYSTEMS.snomed, code: "4241000179101", display: "Laboratory report" },
    imaging: { system: SYSTEMS.snomed, code: "4201000179104", display: "Imaging report" },
};

const LAB_REPORT_TYPES = new Set(["BLOOD_TEST", "URINE_TEST"]);
const IMAGING_REPORT_TYPES = new Set(["X_RAY", "MRI", "CT_SCAN", "ULTRASOUND"]);
// Report types exported as DiagnosticReportRecord. PRESCRIPTION and
// DISCHARGE_SUMMARY uploads belong in other record types (not built yet).
const DIAGNOSTIC_REPORT_TYPES = new Set([
    ...LAB_REPORT_TYPES,
    ...IMAGING_REPORT_TYPES,
    "ECG",
    "OTHER",
]);

// Our canonical lab codes (ai-service/app/services/lab_names.py) -> LOINC.
const LAB_LOINC = {
    hemoglobin: { code: "718-7", display: "Hemoglobin [Mass/volume] in Blood", verified: true },
    hba1c: { code: "4548-4", display: "Hemoglobin A1c/Hemoglobin.total in Blood", verified: true },
    fasting_glucose: { code: "1558-6", display: "Fasting glucose [Mass/volume] in Serum or Plasma", verified: true },
    postprandial_glucose: { code: "1521-4", display: "Glucose [Mass/volume] in Serum or Plasma --2 hours post meal", verified: true },
    random_glucose: { code: "2345-7", display: "Glucose [Mass/volume] in Serum or Plasma", verified: true },
    total_cholesterol: { code: "2093-3", display: "Cholesterol [Mass/volume] in Serum or Plasma", verified: true },
    ldl: { code: "2089-1", display: "Cholesterol in LDL [Mass/volume] in Serum or Plasma", verified: true },
    hdl: { code: "2085-9", display: "Cholesterol in HDL [Mass/volume] in Serum or Plasma", verified: true },
    triglycerides: { code: "2571-8", display: "Triglyceride [Mass/volume] in Serum or Plasma", verified: true },
    vldl: { code: "13458-5", display: "Cholesterol in VLDL [Mass/volume] in Serum or Plasma by calculation", verified: false },
    creatinine: { code: "2160-0", display: "Creatinine [Mass/volume] in Serum or Plasma", verified: true },
    urea: { code: "3091-6", display: "Urea [Mass/volume] in Serum or Plasma", verified: false },
    bun: { code: "3094-0", display: "Urea nitrogen [Mass/volume] in Serum or Plasma", verified: true },
    uric_acid: { code: "3084-1", display: "Urate [Mass/volume] in Serum or Plasma", verified: true },
    egfr: { code: "62238-1", display: "Glomerular filtration rate/1.73 sq M.predicted [Volume Rate/Area] in Serum, Plasma or Blood by Creatinine-based formula (CKD-EPI)", verified: false },
    tsh: { code: "3016-3", display: "Thyrotropin [Units/volume] in Serum or Plasma", verified: true },
    t3: { code: "3053-6", display: "Triiodothyronine (T3) [Mass/volume] in Serum or Plasma", verified: false },
    t4: { code: "3026-2", display: "Thyroxine (T4) [Mass/volume] in Serum or Plasma", verified: false },
    vitamin_d: { code: "62292-8", display: "25-Hydroxyvitamin D2+25-Hydroxyvitamin D3 [Mass/volume] in Serum or Plasma", verified: false },
    vitamin_b12: { code: "2132-9", display: "Cobalamin (Vitamin B12) [Mass/volume] in Serum or Plasma", verified: false },
    alt: { code: "1742-6", display: "Alanine aminotransferase [Enzymatic activity/volume] in Serum or Plasma", verified: true },
    ast: { code: "1920-8", display: "Aspartate aminotransferase [Enzymatic activity/volume] in Serum or Plasma", verified: true },
    alp: { code: "6768-6", display: "Alkaline phosphatase [Enzymatic activity/volume] in Serum or Plasma", verified: true },
    bilirubin_total: { code: "1975-2", display: "Bilirubin.total [Mass/volume] in Serum or Plasma", verified: true },
    wbc: { code: "6690-2", display: "Leukocytes [#/volume] in Blood by Automated count", verified: true },
    rbc: { code: "789-8", display: "Erythrocytes [#/volume] in Blood by Automated count", verified: true },
    platelets: { code: "777-3", display: "Platelets [#/volume] in Blood by Automated count", verified: true },
    esr: { code: "30341-2", display: "Erythrocyte sedimentation rate", verified: false },
    crp: { code: "1988-5", display: "C reactive protein [Mass/volume] in Serum or Plasma", verified: true },
    sodium: { code: "2951-2", display: "Sodium [Moles/volume] in Serum or Plasma", verified: true },
    potassium: { code: "2823-3", display: "Potassium [Moles/volume] in Serum or Plasma", verified: true },
    calcium: { code: "17861-6", display: "Calcium [Mass/volume] in Serum or Plasma", verified: true },
    ferritin: { code: "2276-4", display: "Ferritin [Mass/volume] in Serum or Plasma", verified: true },
    iron: { code: "2498-4", display: "Iron [Mass/volume] in Serum or Plasma", verified: true },
};

// Lab units as printed on Indian reports -> UCUM. Keys are normalised by
// normaliseUnitKey (lower case, µ/μ -> u, no spaces). Units we cannot map
// are exported as `unit` text only, without a UCUM code.
const UCUM_BY_UNIT = {
    "g/dl": "g/dL",
    "mg/dl": "mg/dL",
    "ug/dl": "ug/dL",
    "mcg/dl": "ug/dL",
    "ng/dl": "ng/dL",
    "ng/ml": "ng/mL",
    "pg/ml": "pg/mL",
    "mg/l": "mg/L",
    "g/l": "g/L",
    "%": "%",
    "mmol/l": "mmol/L",
    "umol/l": "umol/L",
    "meq/l": "meq/L",
    "u/l": "U/L",
    "iu/l": "[IU]/L",
    "miu/l": "m[IU]/L",
    "miu/ml": "m[IU]/mL",
    "uiu/ml": "u[IU]/mL",
    "mm/hr": "mm/h",
    "mm/h": "mm/h",
    "mm/1sthr": "mm/h",
    "fl": "fL",
    "pg": "pg",
    "/ul": "/uL",
    "cells/ul": "/uL",
    "/cumm": "/uL",
    "/cmm": "/uL",
    "cells/cumm": "/uL",
    "10^3/ul": "10*3/uL",
    "x10^3/ul": "10*3/uL",
    "10*3/ul": "10*3/uL",
    "thou/ul": "10*3/uL",
    "10^6/ul": "10*6/uL",
    "x10^6/ul": "10*6/uL",
    "10*6/ul": "10*6/uL",
    "mill/cumm": "10*6/uL",
    "million/ul": "10*6/uL",
    "million/cumm": "10*6/uL",
    "lakh/cumm": "10*5/uL",
    "lakhs/cumm": "10*5/uL",
    "ml/min/1.73m2": "mL/min/{1.73_m2}",
    "ml/min/1.73m^2": "mL/min/{1.73_m2}",
};

const normaliseUnitKey = (unit) =>
    String(unit).toLowerCase().replace(/[µμ]/g, "u").replace(/\s+/g, "");

const ucumFor = (unit) => (unit ? UCUM_BY_UNIT[normaliseUnitKey(unit)] || null : null);

// Our vital types (modules/vitals/vital.model.js) -> LOINC, UCUM and the
// WellnessRecord section and profile they belong to.
const VITAL_CODING = {
    HEART_RATE: { loinc: "8867-4", display: "Heart rate", ucum: "/min", unit: "beats/minute", section: "VitalSigns", verified: true },
    RESTING_HEART_RATE: { loinc: "40443-4", display: "Heart rate --resting", ucum: "/min", unit: "beats/minute", section: "VitalSigns", verified: false },
    SPO2: { loinc: "59408-5", display: "Oxygen saturation in Arterial blood by Pulse oximetry", ucum: "%", unit: "%", section: "VitalSigns", verified: true, extraLoinc: { code: "2708-6", display: "Oxygen saturation in Arterial blood" } },
    BLOOD_PRESSURE: { loinc: "85354-9", display: "Blood pressure panel with all children optional", ucum: "mm[Hg]", unit: "mmHg", section: "VitalSigns", verified: true },
    TEMPERATURE: { loinc: "8310-5", display: "Body temperature", ucum: "Cel", unit: "Cel", section: "VitalSigns", verified: true },
    RESPIRATORY_RATE: { loinc: "9279-1", display: "Respiratory rate", ucum: "/min", unit: "breaths/minute", section: "VitalSigns", verified: true },
    WEIGHT: { loinc: "29463-7", display: "Body weight", ucum: "kg", unit: "kg", section: "BodyMeasurement", verified: true },
    STEPS: { loinc: "55423-8", display: "Number of steps in unspecified time Pedometer", ucum: "{steps}", unit: "steps", section: "PhysicalActivity", verified: false },
    BLOOD_GLUCOSE: { loinc: "2339-0", display: "Glucose [Mass/volume] in Blood", ucum: "mg/dL", unit: "mg/dL", section: "OtherObservations", verified: true },
    HRV: { loinc: "80404-7", display: "R-R interval.standard deviation (Heart rate variability)", ucum: "ms", unit: "ms", section: "OtherObservations", verified: false },
    SLEEP: { loinc: "93832-4", display: "Sleep duration", ucum: "min", unit: "min", section: "OtherObservations", verified: true },
};

const BP_COMPONENTS = {
    systolic: { code: "8480-6", display: "Systolic blood pressure" },
    diastolic: { code: "8462-4", display: "Diastolic blood pressure" },
};

// WellnessRecord section slices are matched on title (IG v6.5.0).
const WELLNESS_SECTIONS = {
    VitalSigns: { title: "Vital Signs", profile: PROFILES.ObservationVitalSigns, category: "vital-signs" },
    BodyMeasurement: { title: "Body Measurement", profile: PROFILES.ObservationBodyMeasurement, category: "vital-signs" },
    PhysicalActivity: { title: "Physical Activity", profile: PROFILES.ObservationPhysicalActivity, category: "activity" },
    OtherObservations: { title: "Other Observations", profile: null, category: null },
};

const INTERPRETATION = {
    HIGH: { code: "H", display: "High" },
    LOW: { code: "L", display: "Low" },
    WITHIN_RANGE: { code: "N", display: "Normal" },
};

module.exports = {
    PROFILES,
    SYSTEMS,
    COMPOSITION_TYPES,
    OP_SECTIONS,
    REPORT_DOCUMENT_TYPES,
    LAB_REPORT_TYPES,
    IMAGING_REPORT_TYPES,
    DIAGNOSTIC_REPORT_TYPES,
    LAB_LOINC,
    UCUM_BY_UNIT,
    ucumFor,
    VITAL_CODING,
    BP_COMPONENTS,
    WELLNESS_SECTIONS,
    INTERPRETATION,
};
