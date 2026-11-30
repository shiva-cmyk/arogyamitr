// Encrypts sensitive fields written before field-level encryption existed,
// and re-encrypts values under an older key after a key rotation.
// Idempotent: values already under the current key are left alone.
//
//   npm run encrypt:backfill              # apply
//   npm run encrypt:backfill -- --dry-run # count only
//
// Needs MONGO_URI and FIELD_ENCRYPTION_KEY (+ FIELD_ENCRYPTION_OLD_KEYS when
// rotating). See docs/SECURITY.md, "Key rotation".
require("dotenv").config();

const mongoose = require("mongoose");

const { BSON } = mongoose.mongo;

const {
    assertEncryptionConfigured,
    encryptPlain,
    encryptedPathsOf,
} = require("../src/security/fieldEncryption");

const MODELS = [
    () => require("../src/modules/patients/patient.model"),
    () => require("../src/modules/reports/report.model"),
    () => require("../src/modules/prescriptions/prescription.model"),
    () => require("../src/modules/appointments/appointment.model"),
];

const valueAt = (doc, segments) =>
    segments.reduce((value, key) => (value == null ? undefined : value[key]), doc);

// The path to $set for an encrypted path: the whole array when the path runs
// through one (e.g. "medicalHistory" for "medicalHistory.condition").
const writePathFor = (doc, segments) => {
    for (let index = 1; index <= segments.length; index += 1) {
        if (Array.isArray(valueAt(doc, segments.slice(0, index)))) {
            return segments.slice(0, index).join(".");
        }
    }

    return segments.join(".");
};

const backfillModel = async (Model, { dryRun }) => {
    const paths = encryptedPathsOf(Model.schema);
    // Whole top-level fields: a projection of "medicalHistory.condition"
    // would drop the array's other keys, and we may write the array back.
    const projection = Object.fromEntries(paths.map((path) => [path.split(".")[0], 1]));
    const cursor = Model.collection.find({}, { projection });
    let scanned = 0;
    let updated = 0;

    for await (const raw of cursor) {
        scanned += 1;

        // A BSON round-trip keeps ObjectIds and Dates intact (structuredClone
        // would turn them into plain objects).
        const original = BSON.deserialize(BSON.serialize(raw));

        if (!encryptPlain(Model.schema, raw)) {
            continue;
        }

        const writePaths = [
            ...new Set(paths.map((path) => writePathFor(original, path.split(".")))),
        ];
        const $set = {};
        const guard = { _id: raw._id };

        for (const path of writePaths) {
            const segments = path.split(".");
            const before = valueAt(original, segments);

            if (before === undefined) continue;

            $set[path] = valueAt(raw, segments);
            // Skip the document if someone changed it since we read it.
            guard[path] = before;
        }

        if (Object.keys($set).length === 0) continue;

        if (!dryRun) {
            const result = await Model.collection.updateOne(guard, { $set });
            updated += result.modifiedCount;
        } else {
            updated += 1;
        }
    }

    return { model: Model.modelName, scanned, updated };
};

const main = async () => {
    const dryRun = process.argv.includes("--dry-run");

    if (!process.env.MONGO_URI) {
        throw new Error("MONGO_URI is required");
    }

    if (!process.env.FIELD_ENCRYPTION_KEY) {
        throw new Error("FIELD_ENCRYPTION_KEY is required (the key your API uses)");
    }

    assertEncryptionConfigured();
    await mongoose.connect(process.env.MONGO_URI);

    for (const load of MODELS) {
        const result = await backfillModel(load(), { dryRun });
        console.log(
            `${result.model}: scanned ${result.scanned}, ${dryRun ? "would update" : "updated"} ${result.updated}`
        );
    }

    await mongoose.disconnect();
};

if (require.main === module) {
    main().catch(async (error) => {
        console.error("Backfill failed:", error.message);
        await mongoose.disconnect().catch(() => {});
        process.exit(1);
    });
}

module.exports = {
    backfillModel,
    MODELS,
};
