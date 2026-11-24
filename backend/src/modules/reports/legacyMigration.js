// Copies records from the retired /api/medical-reports module (its
// "MedicalReport" collection) into the unified Report model (DECISIONS D3).
// Safe to run any number of times: each legacy record is copied once,
// tracked by Report.legacyMedicalReportId. The legacy collection itself is
// left untouched, so nothing is lost if a copy ever needs re-checking.
const MedicalReport = require("./legacyMedicalReport.model");
const Report = require("./report.model");
const Patient = require("../patients/patient.model");

const REPORT_TYPES = Report.schema.path("reportType").enumValues;

// The legacy module never actually sent reports for analysis, so only
// finished states carry over; anything "in progress" starts fresh. (A
// PENDING copy would otherwise be re-queued at start-up and fail, since
// legacy reports are links with no stored file.)
const ANALYSIS_STATUS = {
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
        reportType: REPORT_TYPES.includes(normalizedType) ? normalizedType : "OTHER",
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

// Returns counts; with apply: false nothing is written (dry run).
const migrateLegacyMedicalReports = async ({ apply = true, log = () => {} } = {}) => {
    const migratedIds = new Set(
        (
            await Report.find({ legacyMedicalReportId: { $exists: true } })
                .select("legacyMedicalReportId")
                .lean()
        ).map((r) => String(r.legacyMedicalReportId))
    );

    const legacyReports = await MedicalReport.find({}).lean();
    const pending = legacyReports.filter((r) => !migratedIds.has(String(r._id)));
    const result = {
        total: legacyReports.length,
        alreadyMigrated: legacyReports.length - pending.length,
        toMigrate: pending.length,
        migrated: 0,
        skipped: 0,
    };

    if (!apply) {
        return result;
    }

    for (const legacy of pending) {
        const patient = await Patient.findById(legacy.patientId).select("userId").lean();

        if (!patient) {
            log(`Skipping legacy report ${legacy._id}: patient not found`);
            result.skipped += 1;
            continue;
        }

        try {
            await Report.create(toReport(legacy, patient.userId));
            result.migrated += 1;
        } catch (error) {
            // Another instance copied it at the same moment (unique index).
            if (error.code !== 11000) throw error;
        }
    }

    return result;
};

module.exports = {
    toReport,
    migrateLegacyMedicalReports,
};
