const mongoose = require("mongoose");

const {
    VITAL_TYPES,
    SOURCE_KINDS,
    Vital,
    AlertRule,
    VitalAlert,
} = require("./vital.model");
const Patient = require("../patients/patient.model");
const { AccessGrant } = require("../consents/consent.model");
const { authorizeDoctorAccess } = require("../consents/consent.service");
const Doctor = require("../doctors/doctor.model");
const { notify } = require("../notifications/notification.service");
const {
    notifyCaregiversOfVitalAlert,
    vitalAlertMessage,
} = require("../caregivers/caregiver.notifications");
const { msg, languagesFor } = require("../../i18n");

const MAX_BATCH = 500;
// Only fresh readings can raise alerts; a backfill of last month's data
// must not page anyone.
const ALERT_WINDOW_MS = 6 * 60 * 60 * 1000;
const ALERT_COOLDOWN_MS = 60 * 60 * 1000;
const DAY_MS = 86400000;

// Conservative adult defaults, most severe tier first. A doctor's rule for
// a type replaces these for that patient. Informational only: readings from
// consumer devices are not diagnostic.
const DEFAULT_RULES = {
    SPO2: [
        { min: 88, severity: "CRITICAL" },
        { min: 92, severity: "WARNING" },
    ],
    HEART_RATE: [
        { min: 40, max: 140, severity: "CRITICAL" },
        { min: 50, max: 120, severity: "WARNING" },
    ],
    RESTING_HEART_RATE: [{ min: 40, max: 110, severity: "WARNING" }],
    BLOOD_PRESSURE: [
        { max: 180, diastolicMax: 120, severity: "CRITICAL" },
        { max: 140, diastolicMax: 90, severity: "WARNING" },
    ],
    TEMPERATURE: [
        { max: 39.5, severity: "CRITICAL" },
        { min: 35, max: 38, severity: "WARNING" },
    ],
    BLOOD_GLUCOSE: [
        { min: 54, max: 400, severity: "CRITICAL" },
        { min: 70, max: 250, severity: "WARNING" },
    ],
    RESPIRATORY_RATE: [
        { min: 8, max: 30, severity: "CRITICAL" },
        { min: 10, max: 24, severity: "WARNING" },
    ],
};

// Daily totals rather than averages for these.
const SUMMED_TYPES = ["STEPS", "SLEEP"];

const httpError = (message, statusCode, details) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    if (details) error.details = details;
    return error;
};

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

// Returns [reading, null] or [null, reason].
const normalizeReading = (input, patientId, now = new Date()) => {
    if (!input || typeof input !== "object") return [null, "Reading must be an object"];

    const spec = VITAL_TYPES[input.type];
    if (!spec) return [null, `Unknown type: ${input.type}`];

    if (input.unit !== undefined && input.unit !== spec.unit) {
        return [null, `Unit for ${input.type} must be ${spec.unit}`];
    }

    const measuredAt = new Date(input.measuredAt);
    if (Number.isNaN(measuredAt.getTime())) return [null, "Invalid measuredAt"];
    if (measuredAt.getTime() > now.getTime() + 5 * 60000) return [null, "measuredAt is in the future"];
    if (measuredAt.getTime() < now.getTime() - 730 * DAY_MS) return [null, "measuredAt is more than 2 years old"];

    const kind = input.source?.kind;
    if (!SOURCE_KINDS.includes(kind)) {
        return [null, `source.kind must be one of ${SOURCE_KINDS.join(", ")}`];
    }

    const reading = {
        patientId,
        type: input.type,
        unit: spec.unit,
        measuredAt,
        source: {
            kind,
            app: typeof input.source.app === "string" ? input.source.app.slice(0, 60) : undefined,
            device: typeof input.source.device === "string" ? input.source.device.slice(0, 120) : undefined,
        },
        externalId:
            typeof input.externalId === "string" && input.externalId
                ? input.externalId.slice(0, 200)
                : undefined,
    };

    if (input.type === "BLOOD_PRESSURE") {
        const { systolic, diastolic } = input;

        if (!isNumber(systolic) || !isNumber(diastolic)) return [null, "systolic and diastolic are required"];
        if (systolic < 50 || systolic > 260 || diastolic < 30 || diastolic > 160) {
            return [null, "Blood pressure is outside the plausible range"];
        }
        if (diastolic >= systolic) return [null, "Diastolic must be lower than systolic"];

        reading.systolic = systolic;
        reading.diastolic = diastolic;
    } else {
        if (!isNumber(input.value)) return [null, "value must be a number"];
        if (input.value < spec.min || input.value > spec.max) {
            return [null, `${input.type} value is outside the plausible range`];
        }

        reading.value = input.value;
    }

    return [reading, null];
};

const describeReading = (vital) =>
    vital.type === "BLOOD_PRESSURE"
        ? `${vital.systolic}/${vital.diastolic} mmHg`
        : `${vital.value} ${vital.unit}`;

const breaches = (rule, vital) => {
    if (vital.type === "BLOOD_PRESSURE") {
        return (
            (isNumber(rule.max) && vital.systolic >= rule.max) ||
            (isNumber(rule.min) && vital.systolic < rule.min) ||
            (isNumber(rule.diastolicMax) && vital.diastolic >= rule.diastolicMax)
        );
    }

    return (
        (isNumber(rule.min) && vital.value < rule.min) ||
        (isNumber(rule.max) && vital.value > rule.max)
    );
};

const SEVERITY_RANK = { WARNING: 1, CRITICAL: 2 };

const notifyCareTeam = async (patient, alert) => {
    const critical = alert.severity === "CRITICAL";
    const priority = critical ? "CRITICAL" : "HIGH";
    const message = vitalAlertMessage(alert);

    // Critical: the "call 108 / 112 or use SOS" advice is part of the text
    // in every language (see the i18n catalogues).
    await notify(patient.userId, {
        type: "VITAL_ALERT",
        title: critical ? msg("vitals.alert.critical.title", { alert: message }) : message,
        body: msg(critical ? "vitals.alert.critical.body" : "vitals.alert.warning.body"),
        priority,
        data: { alertId: alert._id, call: critical ? ["108", "112"] : undefined },
    });

    // Doctors the patient has shared vitals with get a triage item.
    const grants = await AccessGrant.find({
        patientId: patient._id,
        scopes: "VITALS",
        status: "ACTIVE",
        expiresAt: { $gt: new Date() },
    }).populate("doctorId", "userId");

    const doctorLanguages = await languagesFor(grants.map((grant) => grant.doctorId?.userId));

    for (const grant of grants) {
        const doctorUserId = grant.doctorId?.userId;

        await notify(
            doctorUserId,
            {
                type: "PATIENT_VITAL_ALERT",
                title: msg("vitals.alert.doctor.title", { alert: message }),
                priority,
                data: { alertId: alert._id, patientId: patient._id },
            },
            { language: doctorUserId && doctorLanguages.get(String(doctorUserId)) }
        );
    }

    // Family caregivers who asked for alerts (never throws).
    await notifyCaregiversOfVitalAlert(patient._id, alert);
};

// Raises at most one alert per type per batch: the most severe breach.
const evaluateAlerts = async (patient, vitals, now = new Date()) => {
    const fresh = vitals.filter(
        (vital) => now.getTime() - vital.measuredAt.getTime() <= ALERT_WINDOW_MS
    );

    if (fresh.length === 0) return [];

    const doctorRules = await AlertRule.find({ patientId: patient._id }).lean();
    const ruleFor = (type) => {
        const custom = doctorRules.find((rule) => rule.type === type);
        return custom
            ? { tiers: [custom], source: "DOCTOR" }
            : { tiers: DEFAULT_RULES[type] || [], source: "DEFAULT" };
    };

    const worstByType = new Map();

    for (const vital of fresh) {
        const { tiers, source } = ruleFor(vital.type);
        const tier = tiers.find((rule) => breaches(rule, vital));

        if (!tier) continue;

        const current = worstByType.get(vital.type);
        if (!current || SEVERITY_RANK[tier.severity] > SEVERITY_RANK[current.tier.severity]) {
            worstByType.set(vital.type, { vital, tier, source });
        }
    }

    const raised = [];

    for (const { vital, tier, source } of worstByType.values()) {
        // Don't repeat an alert the care team is already looking at, unless
        // it got worse.
        const recent = await VitalAlert.findOne({
            patientId: patient._id,
            type: vital.type,
            status: "OPEN",
            createdAt: { $gt: new Date(now.getTime() - ALERT_COOLDOWN_MS) },
        }).sort({ createdAt: -1 });

        if (recent && SEVERITY_RANK[recent.severity] >= SEVERITY_RANK[tier.severity]) {
            continue;
        }

        const label = vital.type.replace(/_/g, " ").toLowerCase();
        const alert = await VitalAlert.create({
            patientId: patient._id,
            vitalId: vital._id,
            type: vital.type,
            reading: describeReading(vital),
            measuredAt: vital.measuredAt,
            message: `${label[0].toUpperCase()}${label.slice(1)} ${describeReading(vital)} is outside the safe range`,
            severity: tier.severity,
            ruleSource: source,
        });

        await notifyCareTeam(patient, alert);
        raised.push(alert);
    }

    return raised;
};

const getPatientOrThrow = async (userId) => {
    const patient = await Patient.findOne({ userId });
    if (!patient) throw httpError("Patient profile not found", 404);
    return patient;
};

// ---------- Ingest ----------

// Validates, de-duplicates (by externalId), stores and evaluates alerts for
// readings that belong to `patient` (a Patient document). Shared by the
// batch API and server-side integrations (wearables/). Large inputs are
// processed in chunks of MAX_BATCH. Never throws for bad readings: they are
// returned in `rejected` with their index.
const ingestForPatient = async (patient, readings, { now = new Date() } = {}) => {
    const result = { accepted: 0, duplicates: 0, rejected: [], alerts: [] };

    for (let start = 0; start < readings.length; start += MAX_BATCH) {
        const chunk = await ingestChunk(patient, readings.slice(start, start + MAX_BATCH), now);

        result.accepted += chunk.accepted;
        result.duplicates += chunk.duplicates;
        result.rejected.push(...chunk.rejected.map((r) => ({ ...r, index: r.index + start })));
        result.alerts.push(...chunk.alerts);
    }

    return result;
};

const ingestChunk = async (patient, readings, now) => {
    const valid = [];
    const rejected = [];

    readings.forEach((input, index) => {
        const [reading, reason] = normalizeReading(input, patient._id, now);
        if (reading) valid.push(reading);
        else rejected.push({ index, reason });
    });

    // Re-syncs resend readings we already have; skip them up front.
    const externalIds = valid.map((r) => r.externalId).filter(Boolean);
    const known = new Set(
        externalIds.length
            ? (await Vital.find({ patientId: patient._id, externalId: { $in: externalIds } })
                .select("externalId")
                .lean()).map((v) => v.externalId)
            : []
    );
    const seen = new Set();
    const fresh = valid.filter((reading) => {
        if (!reading.externalId) return true;
        if (known.has(reading.externalId) || seen.has(reading.externalId)) return false;
        seen.add(reading.externalId);
        return true;
    });

    let duplicates = valid.length - fresh.length;
    let inserted = [];

    if (fresh.length > 0) {
        try {
            inserted = await Vital.insertMany(fresh, { ordered: false });
        } catch (error) {
            // A concurrent sync of the same reading; anything else is real.
            if (error.code !== 11000) throw error;

            inserted = await Vital.find({
                patientId: patient._id,
                createdAt: { $gte: now },
                externalId: { $in: fresh.map((r) => r.externalId).filter(Boolean) },
            });
            duplicates += fresh.length - inserted.length;
        }
    }

    const alerts = await evaluateAlerts(patient, inserted, now);

    return {
        accepted: inserted.length,
        duplicates,
        rejected,
        alerts: alerts.map((alert) => ({
            _id: alert._id,
            type: alert.type,
            severity: alert.severity,
            // Lets clients show the alert in the reader's language (D17).
            reading: alert.reading,
            message: alert.message,
        })),
    };
};

const ingestBatch = async (patientUserId, readings) => {
    if (!Array.isArray(readings) || readings.length === 0) {
        throw httpError("readings must be a non-empty list", 400);
    }

    if (readings.length > MAX_BATCH) {
        throw httpError(`At most ${MAX_BATCH} readings per batch`, 400);
    }

    const patient = await getPatientOrThrow(patientUserId);

    return ingestForPatient(patient, readings);
};

// ---------- Queries (shared by patient and consented doctor) ----------

const parseRange = ({ days }) => {
    const span = Math.min(365, Math.max(1, Number.parseInt(days, 10) || 30));
    return new Date(Date.now() - span * DAY_MS);
};

const listVitals = (patientId, query = {}) => {
    const filter = { patientId, measuredAt: { $gte: parseRange(query) } };

    if (query.type) {
        if (!VITAL_TYPES[query.type]) throw httpError("Unknown vital type", 400);
        filter.type = query.type;
    }

    return Vital.find(filter)
        .sort({ measuredAt: -1 })
        .limit(Math.min(2000, Number(query.limit) || 500))
        .lean();
};

// Daily min/max/avg (or totals for steps and sleep) in Indian time.
const summarizeVitals = async (patientId, query = {}) => {
    const since = parseRange(query);
    const types = query.type ? [query.type] : Object.keys(VITAL_TYPES);

    if (query.type && !VITAL_TYPES[query.type]) throw httpError("Unknown vital type", 400);

    const rows = await Vital.aggregate([
        { $match: { patientId: new mongoose.Types.ObjectId(String(patientId)), type: { $in: types }, measuredAt: { $gte: since } } },
        {
            $group: {
                _id: {
                    type: "$type",
                    day: { $dateToString: { format: "%Y-%m-%d", date: "$measuredAt", timezone: "Asia/Kolkata" } },
                },
                min: { $min: "$value" },
                max: { $max: "$value" },
                avg: { $avg: "$value" },
                sum: { $sum: "$value" },
                systolicAvg: { $avg: "$systolic" },
                diastolicAvg: { $avg: "$diastolic" },
                systolicMax: { $max: "$systolic" },
                diastolicMax: { $max: "$diastolic" },
                count: { $sum: 1 },
                sources: { $addToSet: "$source.kind" },
            },
        },
        { $sort: { "_id.day": 1 } },
    ]);

    const byType = {};
    const round = (n) => (isNumber(n) ? Math.round(n * 10) / 10 : null);

    for (const row of rows) {
        const { type, day } = row._id;
        const list = (byType[type] ||= { type, unit: VITAL_TYPES[type].unit, days: [] });

        list.days.push(
            type === "BLOOD_PRESSURE"
                ? {
                    date: day,
                    systolicAvg: round(row.systolicAvg),
                    diastolicAvg: round(row.diastolicAvg),
                    systolicMax: row.systolicMax,
                    diastolicMax: row.diastolicMax,
                    count: row.count,
                    sources: row.sources,
                }
                : {
                    date: day,
                    ...(SUMMED_TYPES.includes(type)
                        ? { total: round(row.sum) }
                        : { min: row.min, max: row.max, avg: round(row.avg) }),
                    count: row.count,
                    sources: row.sources,
                }
        );
    }

    const latest = await Vital.aggregate([
        { $match: { patientId: new mongoose.Types.ObjectId(String(patientId)), type: { $in: types } } },
        { $sort: { measuredAt: -1 } },
        { $group: { _id: "$type", reading: { $first: "$$ROOT" } } },
    ]);

    for (const { _id: type, reading } of latest) {
        const list = (byType[type] ||= { type, unit: VITAL_TYPES[type].unit, days: [] });
        list.latest = {
            value: reading.value,
            systolic: reading.systolic,
            diastolic: reading.diastolic,
            measuredAt: reading.measuredAt,
            source: reading.source,
        };
    }

    return Object.values(byType);
};

const listAlerts = (patientIds, { status } = {}) => {
    const filter = { patientId: { $in: patientIds } };
    if (status) filter.status = status;

    return VitalAlert.find(filter)
        .populate({ path: "patientId", select: "userId", populate: { path: "userId", select: "name" } })
        .sort({ createdAt: -1 })
        .limit(200);
};

const getRules = async (patientId) => {
    const custom = await AlertRule.find({ patientId }).lean();

    return Object.keys(DEFAULT_RULES).map((type) => {
        const rule = custom.find((r) => r.type === type);
        return rule
            ? { type, source: "DOCTOR", rules: [rule] }
            : { type, source: "DEFAULT", rules: DEFAULT_RULES[type] };
    });
};

// ---------- Patient ----------

const getMyVitals = async (userId, query) => listVitals((await getPatientOrThrow(userId))._id, query);
const getMySummary = async (userId, query) => summarizeVitals((await getPatientOrThrow(userId))._id, query);
const getMyAlerts = async (userId, query) => listAlerts([(await getPatientOrThrow(userId))._id], query);
const getMyRules = async (userId) => getRules((await getPatientOrThrow(userId))._id);

// ---------- Doctor (requires VITALS consent; every read is logged) ----------

const assertVitalsAccess = async (doctorUserId, patientId, action, ip) => {
    if (!mongoose.Types.ObjectId.isValid(patientId)) throw httpError("Invalid patientId", 400);

    const grant = await authorizeDoctorAccess(doctorUserId, patientId, "VITALS", { action, ip });

    if (!grant) {
        throw httpError("You do not have the patient's consent to view their vitals", 403);
    }
};

const getPatientVitalsForDoctor = async (doctorUserId, patientId, query, ip) => {
    await assertVitalsAccess(doctorUserId, patientId, "VIEW_VITALS", ip);
    return listVitals(patientId, query);
};

const getPatientSummaryForDoctor = async (doctorUserId, patientId, query, ip) => {
    await assertVitalsAccess(doctorUserId, patientId, "VIEW_VITALS", ip);
    return summarizeVitals(patientId, query);
};

const getPatientRulesForDoctor = async (doctorUserId, patientId, ip) => {
    await assertVitalsAccess(doctorUserId, patientId, "VIEW_VITAL_RULES", ip);
    return getRules(patientId);
};

// Body: { rules: [{ type, min?, max?, diastolicMax?, severity?, note? }] }
// A rule with no limits removes the doctor's rule (back to defaults).
const setPatientRules = async (doctorUserId, patientId, rules, ip) => {
    await assertVitalsAccess(doctorUserId, patientId, "SET_VITAL_RULES", ip);

    if (!Array.isArray(rules)) throw httpError("rules must be a list", 400);

    const errors = {};

    rules.forEach((rule, index) => {
        if (!DEFAULT_RULES[rule?.type]) errors[`rules.${index}.type`] = "Alerts are not supported for this type";
        for (const key of ["min", "max", "diastolicMax"]) {
            if (rule?.[key] !== undefined && rule[key] !== null && !isNumber(rule[key])) {
                errors[`rules.${index}.${key}`] = `${key} must be a number`;
            }
        }
        if (isNumber(rule?.min) && isNumber(rule?.max) && rule.min >= rule.max) {
            errors[`rules.${index}`] = "min must be below max";
        }
        if (rule?.severity && !["WARNING", "CRITICAL"].includes(rule.severity)) {
            errors[`rules.${index}.severity`] = "severity must be WARNING or CRITICAL";
        }
    });

    if (Object.keys(errors).length) throw httpError("Validation failed", 400, errors);

    for (const rule of rules) {
        const limits = ["min", "max", "diastolicMax"].filter((key) => isNumber(rule[key]));

        if (limits.length === 0) {
            await AlertRule.deleteOne({ patientId, type: rule.type });
            continue;
        }

        await AlertRule.findOneAndUpdate(
            { patientId, type: rule.type },
            {
                $set: {
                    min: isNumber(rule.min) ? rule.min : undefined,
                    max: isNumber(rule.max) ? rule.max : undefined,
                    diastolicMax: isNumber(rule.diastolicMax) ? rule.diastolicMax : undefined,
                    severity: rule.severity || "WARNING",
                    note: typeof rule.note === "string" ? rule.note.slice(0, 300) : undefined,
                    createdBy: doctorUserId,
                },
            },
            { upsert: true }
        );
    }

    return getRules(patientId);
};

// Patients who currently share vitals with this doctor.
const vitalsPatientIdsFor = async (doctorUserId) => {
    const doctor = await Doctor.findOne({ userId: doctorUserId });
    if (!doctor) throw httpError("Doctor profile not found", 404);

    const grants = await AccessGrant.find({
        doctorId: doctor._id,
        scopes: "VITALS",
        status: "ACTIVE",
        expiresAt: { $gt: new Date() },
    }).select("patientId");

    return grants.map((grant) => grant.patientId);
};

const getDoctorAlertWorklist = async (doctorUserId, query) =>
    listAlerts(await vitalsPatientIdsFor(doctorUserId), { status: query.status || "OPEN" });

const acknowledgeAlert = async (doctorUserId, alertId, note) => {
    if (!mongoose.Types.ObjectId.isValid(alertId)) throw httpError("Invalid alertId", 400);

    const patientIds = (await vitalsPatientIdsFor(doctorUserId)).map(String);
    const alert = await VitalAlert.findById(alertId);

    if (!alert || !patientIds.includes(String(alert.patientId))) {
        throw httpError("Alert not found", 404);
    }

    const updated = await VitalAlert.findOneAndUpdate(
        { _id: alertId, status: "OPEN" },
        {
            $set: {
                status: "ACKNOWLEDGED",
                acknowledgedBy: doctorUserId,
                acknowledgedAt: new Date(),
                acknowledgementNote: typeof note === "string" ? note.slice(0, 500) : undefined,
            },
        },
        { returnDocument: "after" }
    );

    if (!updated) throw httpError("Alert was already acknowledged", 409);

    const patient = await Patient.findById(alert.patientId).select("userId");
    await notify(patient?.userId, {
        type: "VITAL_ALERT_REVIEWED",
        title: msg("vitals.alertReviewed.title"),
        body: updated.acknowledgementNote,
        data: { alertId: updated._id },
    });

    return updated;
};

module.exports = {
    DEFAULT_RULES,
    summarizeVitals,
    ingestBatch,
    ingestForPatient,
    getMyVitals,
    getMySummary,
    getMyAlerts,
    getMyRules,
    getPatientVitalsForDoctor,
    getPatientSummaryForDoctor,
    getPatientRulesForDoctor,
    setPatientRules,
    getDoctorAlertWorklist,
    acknowledgeAlert,
};
