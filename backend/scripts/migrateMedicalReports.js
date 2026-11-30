// Copies records from the retired /api/medical-reports module into the
// unified Report model (DECISIONS D3). The server also runs this
// automatically at start-up; the script is for checking counts by hand.
//
// Usage: npm run migrate:medical-reports            (dry run, prints counts)
//        npm run migrate:medical-reports -- --apply (writes)
require("dotenv").config();

const mongoose = require("mongoose");

const {
    migrateLegacyMedicalReports,
} = require("../src/modules/reports/legacyMigration");

const main = async () => {
    const apply = process.argv.includes("--apply");

    await mongoose.connect(process.env.MONGO_URI);

    const result = await migrateLegacyMedicalReports({
        apply,
        log: (line) => console.warn(line),
    });

    console.log(
        `Legacy reports: ${result.total}, already migrated: ${result.alreadyMigrated}, to migrate: ${result.toMigrate}`
    );

    if (!apply) {
        console.log("Dry run. Re-run with --apply to write.");
        return;
    }

    console.log(`✅ Migrated ${result.migrated} report(s), skipped ${result.skipped}.`);
};

main()
    .catch((error) => {
        console.error("❌ Migration failed:", error.message);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
