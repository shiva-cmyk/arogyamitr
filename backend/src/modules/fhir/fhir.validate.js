// Structural self-check for the document Bundles we generate. This is not a
// full FHIR validator (no terminology or StructureDefinition checks; use the
// official HL7 validator with the NRCeS IG package for that, see
// docs/ABDM_INTEGRATION.md). It catches the mistakes most likely in our own
// mapping code: missing required elements, references that don't resolve
// inside the Bundle, missing profiles, and leaked database ids.
const { PROFILES } = require("./fhir.codes");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MONGO_ID = /\b[0-9a-f]{24}\b/;

const RECORD_PROFILES = new Set([
    PROFILES.PrescriptionRecord,
    PROFILES.DiagnosticReportRecord,
    PROFILES.OPConsultRecord,
    PROFILES.WellnessRecord,
]);

// Visits every value in a JSON tree, with its path.
const walk = (value, visit, path = "") => {
    visit(value, path);

    if (Array.isArray(value)) {
        value.forEach((item, index) => walk(item, visit, `${path}[${index}]`));
    } else if (value && typeof value === "object") {
        Object.entries(value).forEach(([key, item]) => walk(item, visit, path ? `${path}.${key}` : key));
    }
};

const validateDocumentBundle = (bundle) => {
    const errors = [];
    const fail = (message) => errors.push(message);

    if (bundle?.resourceType !== "Bundle") return ["Not a Bundle"];
    if (bundle.type !== "document") fail("Bundle.type must be 'document'");
    if (!bundle.identifier?.value) fail("Bundle.identifier is required for documents");
    if (!bundle.timestamp) fail("Bundle.timestamp is required for documents");
    if (!bundle.meta?.profile?.includes(PROFILES.DocumentBundle)) fail("Bundle.meta.profile must include DocumentBundle");
    if (!Array.isArray(bundle.entry) || bundle.entry.length === 0) return [...errors, "Bundle has no entries"];

    const fullUrls = new Set();

    bundle.entry.forEach((entry, index) => {
        const resource = entry.resource || {};
        const where = `entry[${index}] ${resource.resourceType}`;

        if (!UUID.test(resource.id || "")) fail(`${where}: id is not a UUID`);
        if (entry.fullUrl !== `urn:uuid:${resource.id}`) fail(`${where}: fullUrl must be urn:uuid:<id>`);
        if (fullUrls.has(entry.fullUrl)) fail(`${where}: duplicate fullUrl`);
        fullUrls.add(entry.fullUrl);

        const profiles = resource.meta?.profile || [];
        if (!profiles.length || !profiles.every((p) => p.startsWith("https://nrces.in/ndhm/fhir/r4/StructureDefinition/"))) {
            fail(`${where}: meta.profile must name NRCeS profiles`);
        }
    });

    const composition = bundle.entry[0].resource;

    if (composition?.resourceType !== "Composition") {
        fail("First entry must be the Composition");
    } else {
        if (!RECORD_PROFILES.has(composition.meta?.profile?.[0])) fail("Composition profile is not an ABDM record type");
        ["status", "type", "subject", "date", "title"].forEach((field) => {
            if (!composition[field]) fail(`Composition.${field} is required`);
        });
        if (!composition.author?.length) fail("Composition.author is required");
        if (!composition.section?.length) fail("Composition.section is required");
        (composition.section || []).forEach((section, index) => {
            if (!section.entry?.length && !section.text) fail(`Composition.section[${index}] needs entries or text`);
        });
    }

    walk(bundle, (value, path) => {
        if (path.endsWith(".reference") && typeof value === "string" && !fullUrls.has(value)) {
            fail(`${path}: reference ${value} does not resolve inside the Bundle`);
        }
        if (typeof value === "string" && MONGO_ID.test(value)) {
            fail(`${path}: looks like an internal database id`);
        }
        if (path.endsWith("._id") || path === "_id") {
            fail(`${path}: internal _id leaked`);
        }
    });

    return errors;
};

module.exports = {
    validateDocumentBundle,
};
