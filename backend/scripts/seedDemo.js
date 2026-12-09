// Puts the demo dataset (the same one scripts/demo.js builds) into the
// database named by MONGO_URI, then exits. This is how a public demo
// deployment is filled; see docs/DEPLOYMENT.md.
//
//   ALLOW_DEMO_SEED=true MONGO_URI="mongodb+srv://..." \
//   FIELD_ENCRYPTION_KEY="<same value as the server>" npm run seed:demo
//
// Three locks keep it from ever running against a real deployment by
// accident:
//   1. it does nothing unless ALLOW_DEMO_SEED is exactly "true";
//   2. it refuses if the database already holds any user, unless --force;
//   3. it never starts a server and never deletes anything.
// It also insists on FIELD_ENCRYPTION_KEY, because seeding with a different
// key than the server uses would write encrypted fields the server cannot
// read back.
const path = require("path");
const mongoose = require("mongoose");

const { seed, DEMO_PASSWORD } = require("./demo");

const force = process.argv.includes("--force");

const stop = (message) => {
    console.error(`Refusing to seed: ${message}`);
    process.exit(1);
};

const main = async () => {
    if (process.env.ALLOW_DEMO_SEED !== "true") {
        stop(
            "ALLOW_DEMO_SEED is not \"true\". This script writes fake patients, " +
            "doctors and hospitals; set ALLOW_DEMO_SEED=true only for a throwaway demo database."
        );
    }

    if (!process.env.MONGO_URI) {
        stop("MONGO_URI is not set.");
    }

    if (!process.env.FIELD_ENCRYPTION_KEY) {
        stop(
            "FIELD_ENCRYPTION_KEY is not set. Use the same value as the deployed API, " +
            "or the seeded records will be unreadable there. Print a new one with:\n" +
            '  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"'
        );
    }

    // Demo report PDFs are written here; harmless and local to this run.
    process.env.UPLOAD_DIR =
        process.env.UPLOAD_DIR || path.join(__dirname, "..", "uploads");
    // Keep the seeding process out of production-only code paths (e.g. the
    // email provider check); nothing here serves traffic.
    process.env.NODE_ENV = process.env.NODE_ENV || "development";

    await mongoose.connect(process.env.MONGO_URI);

    const { name } = mongoose.connection;
    const User = require("../src/modules/auth/auth.model");
    const existing = await User.estimatedDocumentCount();

    if (existing > 0 && !force) {
        await mongoose.disconnect();
        stop(
            `database "${name}" already has ${existing} user account(s). ` +
            "Point MONGO_URI at an empty database, or pass --force if you are certain it is a demo database."
        );
    }

    if (existing > 0) {
        console.warn(`⚠️  --force: seeding on top of ${existing} existing user(s) in "${name}".`);
    }

    console.log(`Seeding demo data into "${name}"…`);
    await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));
    await seed();
    await mongoose.disconnect();

    console.log(`🌱 Demo data seeded into "${name}". All demo passwords: ${DEMO_PASSWORD}`);
    console.log("Sign in as patient@demo.arogya to see a filled-in account.");
};

main().catch(async (error) => {
    console.error("❌ Seeding failed:", error);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
