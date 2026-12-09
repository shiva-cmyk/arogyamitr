// AI analysis of uploaded reports: consent checks, an in-process job runner,
// patient confirmation of values, and cross-report trends.
//
// Jobs run in this process (fine for one instance). Their state lives in
// MongoDB, so a restart recovers them; moving to a durable queue (e.g.
// BullMQ) later only changes `enqueue`.
const mongoose = require("mongoose");

const Report = require("./report.model");
const Patient = require("../patients/patient.model");
const { storage } = require("../../services/storage");
const { extractLabResults } = require("../../services/aiService");
const { notify } = require("../notifications/notification.service");
const { msg, languageForPatient } = require("../../i18n");

const STUCK_AFTER_MS = 10 * 60 * 1000;

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const readAll = (stream) =>
    new Promise((resolve, reject) => {
        const chunks = [];
        stream.on("data", (chunk) => chunks.push(chunk));
        stream.on("end", () => resolve(Buffer.concat(chunks)));
        stream.on("error", reject);
    });

const flagFor = (value, min, max) => {
    if (typeof value !== "number") return "NOT_EVALUATED";
    if (min == null && max == null) return "NOT_EVALUATED";
    if (min != null && value < min) return "LOW";
    if (max != null && value > max) return "HIGH";
    return "WITHIN_RANGE";
};

const toLabResult = (result) => ({
    name: result.name,
    code: result.code || undefined,
    displayName: result.display_name || result.name,
    value: result.value ?? undefined,
    valueText: result.value_text ?? undefined,
    unit: result.unit ?? undefined,
    referenceMin: result.reference_min ?? undefined,
    referenceMax: result.reference_max ?? undefined,
    referenceText: result.reference_text ?? undefined,
    flag: result.flag,
    verifiedInSource: result.verified_in_source !== false,
    confirmedByPatient: false,
});

let activeJobs = 0;

const runAnalysis = async (reportId) => {
    const claimed = await Report.findOneAndUpdate(
        { _id: reportId, "analysis.status": "PENDING" },
        { $set: { "analysis.status": "PROCESSING" } },
        { returnDocument: "after" }
    ).select("+storageKey");

    if (!claimed) {
        return; // already taken or cancelled
    }

    const patient = await Patient.findById(claimed.patientId).populate(
        "userId",
        "name email phone preferredLanguage"
    );

    try {
        // The plain-language explanation is written in the language of
        // whoever reads it: the patient, or a dependant's guardian.
        const language = await languageForPatient(
            patient && { managedBy: patient.managedBy, userId: patient.userId }
        );
        const buffer = await readAll(storage.createReadStream(claimed.storageKey));

        const result = await extractLabResults({
            buffer,
            mimeType: claimed.fileType,
            redactTerms: [
                patient?.userId?.name,
                ...(patient?.userId?.name || "").split(/\s+/),
                patient?.userId?.email,
                patient?.userId?.phone,
                patient?.emergencyContact?.name,
                patient?.emergencyContact?.phone,
            ].filter(Boolean),
            allowVision: Boolean(patient?.aiConsent?.images),
            language,
        });

        await Report.updateOne(
            { _id: reportId },
            {
                $set: {
                    "analysis.status": "COMPLETED",
                    "analysis.source": result.source,
                    "analysis.labResults": (result.lab_results || []).map(toLabResult),
                    "analysis.summary": result.summary,
                    "analysis.explanation": result.explanation || undefined,
                    "analysis.warnings": result.warnings || [],
                    "analysis.errorMessage": undefined,
                    "analysis.analyzedAt": new Date(),
                },
            }
        );

        await notify(patient?.userId?._id, {
            type: "REPORT_ANALYSED",
            title: msg("report.analysed.title", { title: claimed.title }),
            body: msg("report.analysed.body"),
            data: { reportId },
        });
    } catch (error) {
        await Report.updateOne(
            { _id: reportId },
            {
                $set: {
                    "analysis.status": "FAILED",
                    "analysis.errorMessage": error.message.slice(0, 1000),
                },
            }
        );

        await notify(patient?.userId?._id, {
            type: "REPORT_ANALYSIS_FAILED",
            title: msg("report.analysisFailed.title", { title: claimed.title }),
            // A 422 carries the AI service's own patient-facing reason;
            // anything else gets the generic, translated "try again later".
            body:
                error.statusCode === 422 && error.message
                    ? error.message
                    : msg("report.analysisFailed.body"),
            data: { reportId },
        });
    }
};

// Swappable for a durable queue later; returns the job's promise for tests.
const enqueue = (reportId) => {
    activeJobs += 1;

    return new Promise((resolve) => setImmediate(resolve))
        .then(() => runAnalysis(reportId))
        .catch((error) => console.error(`Analysis ${reportId} crashed:`, error))
        .finally(() => {
            activeJobs -= 1;
        });
};

const getOwnedReport = async (patientUserId, reportId) => {
    if (!mongoose.Types.ObjectId.isValid(reportId)) {
        throw httpError("Invalid reportId. Expected MongoDB ObjectId.", 400);
    }

    const patient = await Patient.findOne({ userId: patientUserId });

    if (!patient) {
        throw httpError("Patient profile not found", 404);
    }

    const report = await Report.findOne({ _id: reportId, patientId: patient._id });

    if (!report) {
        throw httpError("Report not found", 404);
    }

    return { patient, report };
};

const requestAnalysis = async (patientUserId, reportId) => {
    const { patient, report } = await getOwnedReport(patientUserId, reportId);

    if (report.source !== "UPLOAD") {
        throw httpError("Only uploaded reports can be analysed", 400);
    }

    if (!patient.aiConsent?.text) {
        throw httpError(
            "Turn on AI report reading in your privacy settings first",
            403
        );
    }

    const updated = await Report.findOneAndUpdate(
        {
            _id: report._id,
            "analysis.status": { $nin: ["PENDING", "PROCESSING"] },
        },
        {
            $set: {
                "analysis.status": "PENDING",
                "analysis.requestedAt": new Date(),
                "analysis.errorMessage": undefined,
            },
        },
        { returnDocument: "after" }
    );

    if (!updated) {
        throw httpError("This report is already being analysed", 409);
    }

    const job = enqueue(updated._id);

    return { report: updated, job };
};

// The patient checks the transcribed values against their document and
// corrects any mistakes. Flags are recomputed from the printed range.
const confirmLabResults = async (patientUserId, reportId, corrections = []) => {
    const { report } = await getOwnedReport(patientUserId, reportId);

    if (report.analysis?.status !== "COMPLETED") {
        throw httpError("This report has no completed analysis to confirm", 400);
    }

    if (!Array.isArray(corrections)) {
        throw httpError("corrections must be a list", 400);
    }

    const results = report.analysis.labResults;

    for (const correction of corrections) {
        // The index must be a plain array position: anything else (notably
        // "__proto__" or a method name) would reach the prototype chain and
        // let a patient write onto objects outside this report.
        const index = correction?.index;
        const validIndex = Number.isInteger(index) && index >= 0 && index < results.length;
        const item = validIndex ? results[index] : null;

        if (!item || typeof correction.value !== "number" || !Number.isFinite(correction.value)) {
            throw httpError("Each correction needs a valid index and numeric value", 400);
        }

        item.value = correction.value;
        item.valueText = String(correction.value);
        // A value the patient typed from their report is verified by them.
        item.verifiedInSource = true;
    }

    for (const item of results) {
        if (item.verifiedInSource) {
            item.flag = flagFor(item.value, item.referenceMin, item.referenceMax);
        }

        item.confirmedByPatient = true;
    }

    await report.save();

    return report;
};

// Per-test series across the patient's analysed reports, oldest first.
const buildTrends = (reports) => {
    const series = new Map();

    for (const report of reports) {
        for (const result of report.analysis?.labResults || []) {
            if (!result.code || typeof result.value !== "number" || !result.verifiedInSource) {
                continue;
            }

            if (!series.has(result.code)) {
                series.set(result.code, {
                    code: result.code,
                    displayName: result.displayName,
                    unit: result.unit,
                    points: [],
                });
            }

            series.get(result.code).points.push({
                reportId: report._id,
                reportTitle: report.title,
                date: report.reportDate,
                value: result.value,
                unit: result.unit,
                referenceMin: result.referenceMin,
                referenceMax: result.referenceMax,
                flag: result.flag,
                confirmed: result.confirmedByPatient,
            });
        }
    }

    return [...series.values()]
        .map((trend) => {
            trend.points.sort((a, b) => new Date(a.date) - new Date(b.date));

            const [first, last] = [trend.points[0], trend.points[trend.points.length - 1]];
            trend.latest = last;
            trend.change =
                trend.points.length > 1 && first.unit === last.unit
                    ? Number((last.value - first.value).toFixed(2))
                    : null;

            return trend;
        })
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
};

const getTrendsForPatientId = async (patientId) =>
    buildTrends(
        await Report.find({
            patientId,
            "analysis.status": "COMPLETED",
        }).sort({ reportDate: 1 })
    );

const getMyTrends = async (patientUserId) => {
    const patient = await Patient.findOne({ userId: patientUserId });

    if (!patient) {
        throw httpError("Patient profile not found", 404);
    }

    return getTrendsForPatientId(patient._id);
};

const setAiConsent = async (patientUserId, { text, images }) => {
    if (typeof text !== "boolean" || typeof images !== "boolean") {
        throw httpError("text and images must be true or false", 400);
    }

    if (images && !text) {
        throw httpError("Image processing requires text processing consent", 400);
    }

    const patient = await Patient.findOneAndUpdate(
        { userId: patientUserId },
        { $set: { aiConsent: { text, images, updatedAt: new Date() } } },
        { returnDocument: "after" }
    );

    if (!patient) {
        throw httpError("Patient profile not found", 404);
    }

    return patient.aiConsent;
};

// Re-queues analyses interrupted by a restart.
const recoverStuckAnalyses = async () => {
    const cutoff = new Date(Date.now() - STUCK_AFTER_MS);

    const stuck = await Report.find({
        $or: [
            { "analysis.status": "PENDING" },
            { "analysis.status": "PROCESSING", "analysis.requestedAt": { $lt: cutoff } },
        ],
    }).select("_id");

    for (const { _id } of stuck) {
        await Report.updateOne({ _id }, { $set: { "analysis.status": "PENDING" } });
        enqueue(_id);
    }

    return stuck.length;
};

module.exports = {
    requestAnalysis,
    confirmLabResults,
    getMyTrends,
    getTrendsForPatientId,
    buildTrends,
    setAiConsent,
    recoverStuckAnalyses,
    activeJobCount: () => activeJobs,
};
