// Copies legacy MedicalReport documents into the unified Report model
// (DECISIONS D3). Safe to run repeatedly: each legacy record is copied once,
// tracked by Report.legacyMedicalReportId. The legacy collection is left
// untouched.
//
// Usage: npm run migrate:medical-reports            (dry run, prints counts)
//        npm run migrate:medical-reports -- --apply (writes)
require("dotenv").config();

const mongoose = require("mongoose");

const MedicalReport = require("../src/modules/medicalReports/medicalReport.model");
const Report = require("../src/modules/reports/report.model");
const Patient = require("../src/modules/patients/patient.model");

const REPORT_TYPES = Report.schema.path("reportType").enumValues;

const ANALYSIS_STATUS = {
    PENDING: "PENDING",
    PROCESSING: "PROCESSING",
    COMPLETED: "COMPLETED",
    FAILED: "FAILED",
};

const toReport = (legacy, uploadedBy) => {
    const normalizedType = String(legacy.reportType || "")
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, "_");

    return {
        patientId: legacy.patientId,
        uploadedBy,
        reportType: REPORT_TYPES.includes(normalizedType)
            ? normalizedType
            : "OTHER",
        title: legacy.reportName,
        description:
            normalizedType && !REPORT_TYPES.includes(normalizedType)
                ? `Original type: ${legacy.reportType}`
                : undefined,
        reportDate: legacy.createdAt,
        fileUrl: legacy.fileUrl,
        source: "LINK",
        analysis: {
            status: ANALYSIS_STATUS[legacy.analysisStatus] || "NOT_REQUESTED",
            extractedText: legacy.extractedText,
            // The legacy ML prediction is intentionally not carried over
            // into patient-facing fields (DECISIONS D2).
            summary: legacy.aiExplanation,
            errorMessage: legacy.errorMessage,
            analyzedAt: legacy.analyzedAt,
        },
        legacyMedicalReportId: legacy._id,
    };
};

const main = async () => {
    const apply = process.argv.includes("--apply");

    await mongoose.connect(process.env.MONGO_URI);

    const migratedIds = new Set(
        (await Report.find({ legacyMedicalReportId: { $exists: true } })
            .select("legacyMedicalReportId")
            .lean()).map((r) => String(r.legacyMedicalReportId))
    );

    const legacyReports = await MedicalReport.find({}).lean();
    const pending = legacyReports.filter((r) => !migratedIds.has(String(r._id)));

    console.log(
        `Legacy reports: ${legacyReports.length}, already migrated: ${migratedIds.size}, to migrate: ${pending.length}`
    );

    if (!apply) {
        console.log("Dry run. Re-run with --apply to write.");
        return;
    }

    let migrated = 0;

    for (const legacy of pending) {
        const patient = await Patient.findById(legacy.patientId).lean();

        if (!patient) {
            console.warn(`Skipping ${legacy._id}: patient not found`);
            continue;
        }

        await Report.create(toReport(legacy, patient.userId));
        migrated += 1;
    }

    console.log(`✅ Migrated ${migrated} report(s).`);
};

main()
    .catch((error) => {
        console.error("❌ Migration failed:", error.message);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
