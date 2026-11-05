const mongoose = require("mongoose");

const { MedicationSchedule, DoseLog, TIME_PATTERN } = require("./medication.model");
const { parseFrequency, parseDuration } = require("./medication.parsing");
const Patient = require("../patients/patient.model");
const { authorizeDoctorAccess } = require("../consents/consent.service");
const { isValidDateString, localDateOf, zonedToUtc } = require("../../utils/zonedTime");

const DEFAULT_TIME_ZONE = "Asia/Kolkata";
const DAY_MS = 86400000;
// A dose not marked taken or skipped within this window counts as missed.
const MISSED_AFTER_MS = 2 * 60 * 60 * 1000;
// How far back a patient may record or correct a dose.
const LOG_WINDOW_DAYS = 7;
// How early a dose may be marked taken.
const EARLY_LOG_MS = 12 * 60 * 60 * 1000;

const httpError = (message, statusCode, details) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    if (details) error.details = details;
    return error;
};

const assertObjectId = (id, name) => {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw httpError(`Invalid ${name}. Expected MongoDB ObjectId.`, 400);
    }
};

const getPatientOrThrow = async (userId) => {
    const patient = await Patient.findOne({ userId });
    if (!patient) throw httpError("Patient profile not found", 404);
    return patient;
};

// ---------- Date helpers (calendar dates as "YYYY-MM-DD") ----------

const addDays = (date, days) => {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

const isValidTimeZone = (timeZone) => {
    try {
        new Intl.DateTimeFormat("en-US", { timeZone });
        return true;
    } catch {
        return false;
    }
};

const sortTimes = (times) => [...new Set(times)].sort();

// Every dose instant of a schedule between two instants (inclusive).
const doseInstants = (schedule, from, to) => {
    const tz = schedule.timeZone || DEFAULT_TIME_ZONE;
    const instants = [];
    let date = localDateOf(from, tz);
    const lastDate = localDateOf(to, tz);

    if (date < schedule.startDate) date = schedule.startDate;

    for (; date <= lastDate; date = addDays(date, 1)) {
        if (schedule.endDate && date > schedule.endDate) break;

        for (const time of schedule.timesOfDay) {
            const at = zonedToUtc(date, time, tz);
            if (at >= from && at <= to) instants.push({ date, time, at });
        }
    }

    return instants;
};

// ---------- Creating schedules from prescriptions ----------

const scheduleFromMedicine = (prescription, medicine, index, timeZone = DEFAULT_TIME_ZONE) => {
    const frequency = parseFrequency(medicine.frequency);

    // "SOS" / "as needed" medicines have no fixed times to remind about.
    if (frequency.asNeeded) return null;

    const duration = parseDuration(medicine.duration);
    const issuedAt = prescription.prescriptionDate || new Date();
    const startDate = localDateOf(new Date(issuedAt), timeZone);

    return {
        patientId: prescription.patientId,
        name: medicine.name,
        dosage: medicine.dosage,
        route: medicine.route,
        instructions: medicine.instructions,
        timesOfDay: frequency.timesOfDay,
        timeZone,
        startDate,
        endDate: duration.openEnded ? null : addDays(startDate, duration.days - 1),
        source: {
            kind: "PRESCRIPTION",
            prescriptionId: prescription._id,
            medicineIndex: index,
        },
        frequencyText: medicine.frequency,
        durationText: medicine.duration,
        needsReview: !frequency.recognized || !duration.recognized,
        effectiveFrom: new Date(),
    };
};

// Called when a doctor issues a prescription. A failure here is logged and
// never undoes the prescription: the patient can add medicines by hand.
const createSchedulesFromPrescription = async (prescription) => {
    try {
        const docs = (prescription.medicines || [])
            .map((medicine, index) => scheduleFromMedicine(prescription, medicine, index))
            .filter(Boolean);

        if (docs.length === 0) return [];

        return await MedicationSchedule.insertMany(docs);
    } catch (error) {
        console.error(
            `Creating medicine schedules for prescription ${prescription._id} failed:`,
            error.message
        );
        return [];
    }
};

const deactivateSchedulesForPrescription = async (prescriptionId, reason) => {
    try {
        const result = await MedicationSchedule.updateMany(
            { "source.prescriptionId": prescriptionId, deletedAt: null },
            { $set: { active: false, inactiveReason: reason } }
        );

        // Reminders already sent for those doses are no longer meaningful.
        const ids = await MedicationSchedule.find({ "source.prescriptionId": prescriptionId }).distinct("_id");
        await DoseLog.deleteMany({ scheduleId: { $in: ids }, status: "PENDING" });

        return result.modifiedCount;
    } catch (error) {
        console.error(`Deactivating schedules for ${prescriptionId} failed:`, error.message);
        return 0;
    }
};

// ---------- Validation ----------

const validateTimes = (timesOfDay, errors) => {
    if (
        !Array.isArray(timesOfDay) ||
        timesOfDay.length < 1 ||
        timesOfDay.length > 8 ||
        !timesOfDay.every((time) => typeof time === "string" && TIME_PATTERN.test(time))
    ) {
        errors.timesOfDay = "Give 1 to 8 times as HH:MM (24-hour), e.g. 08:00";
    }
};

const validateText = (data, field, max, errors, required = false) => {
    const value = data[field];

    if (value === undefined || value === null) {
        if (required) errors[field] = `${field} is required`;
        return;
    }

    if (typeof value !== "string" || (required && value.trim().length < 2) || value.length > max) {
        errors[field] = required
            ? `${field} must be 2-${max} characters`
            : `${field} must be text of at most ${max} characters`;
    }
};

const validateDates = (data, errors) => {
    for (const field of ["startDate", "endDate"]) {
        if (data[field] !== undefined && data[field] !== null && !isValidDateString(data[field])) {
            errors[field] = `${field} must be a date as YYYY-MM-DD`;
        }
    }
};

// ---------- Patient ----------

const toScheduleView = (schedule) => {
    const view = typeof schedule.toObject === "function" ? schedule.toObject() : { ...schedule };
    view.status = schedule.active ? "ACTIVE" : schedule.inactiveReason || "PAUSED";
    return view;
};

const STATUS_FOR_LOG = { TAKEN: "TAKEN", SKIPPED: "SKIPPED", MISSED: "MISSED" };

// Doses of the given schedules for one local day, with what happened to
// each: TAKEN, SKIPPED, MISSED, DUE (now, within the grace window) or
// UPCOMING.
const dosesForDay = async (schedules, date, timeZone, now = new Date()) => {
    const dayStart = zonedToUtc(date, "00:00", timeZone);
    const dayEnd = new Date(zonedToUtc(addDays(date, 1), "00:00", timeZone).getTime() - 1);
    const doses = [];

    for (const schedule of schedules) {
        if (!schedule.active) continue;

        const from = new Date(Math.max(dayStart.getTime(), new Date(schedule.effectiveFrom).getTime()));

        for (const { time, at } of doseInstants(schedule, from, dayEnd)) {
            doses.push({ schedule, time, at });
        }
    }

    const logs = doses.length
        ? await DoseLog.find({
            scheduleId: { $in: schedules.map((s) => s._id) },
            scheduledFor: { $gte: dayStart, $lte: dayEnd },
        }).lean()
        : [];
    const logFor = new Map(logs.map((log) => [`${log.scheduleId}:${log.scheduledFor.getTime()}`, log]));

    return doses
        .map(({ schedule, time, at }) => {
            const log = logFor.get(`${schedule._id}:${at.getTime()}`);
            let status = log && STATUS_FOR_LOG[log.status];

            if (!status) {
                if (at > now) status = "UPCOMING";
                else if (now - at < MISSED_AFTER_MS) status = "DUE";
                else status = "MISSED";
            }

            return {
                scheduleId: schedule._id,
                name: schedule.name,
                dosage: schedule.dosage,
                instructions: schedule.instructions,
                time,
                scheduledFor: at,
                status,
                takenAt: log?.takenAt || null,
                note: log?.note,
            };
        })
        .sort((a, b) => a.scheduledFor - b.scheduledFor || a.name.localeCompare(b.name));
};

const nextDoseFor = (schedules, now = new Date()) => {
    let next = null;

    for (const schedule of schedules) {
        if (!schedule.active) continue;

        const from = new Date(Math.max(now.getTime(), new Date(schedule.effectiveFrom).getTime()));
        const [first] = doseInstants(schedule, from, new Date(from.getTime() + 2 * DAY_MS));

        if (first && (!next || first.at < next.scheduledFor)) {
            next = {
                scheduleId: schedule._id,
                name: schedule.name,
                dosage: schedule.dosage,
                time: first.time,
                scheduledFor: first.at,
            };
        }
    }

    return next;
};

const listSchedules = (patientId) =>
    MedicationSchedule.find({ patientId, deletedAt: null }).sort({ active: -1, name: 1 }).lean();

// Schedules, today's doses and the next dose, for the patient themselves
// or (via the caregiver module) someone allowed to see them.
const getMedicationOverview = async (patientId, now = new Date()) => {
    const schedules = await listSchedules(patientId);
    const timeZone = schedules[0]?.timeZone || DEFAULT_TIME_ZONE;
    const today = localDateOf(now, timeZone);
    const doses = await dosesForDay(schedules, today, timeZone, now);

    return {
        date: today,
        timeZone,
        schedules: schedules.map(toScheduleView),
        today: doses,
        summary: {
            total: doses.length,
            taken: doses.filter((d) => d.status === "TAKEN").length,
            skipped: doses.filter((d) => d.status === "SKIPPED").length,
            missed: doses.filter((d) => d.status === "MISSED").length,
            due: doses.filter((d) => d.status === "DUE").length,
            upcoming: doses.filter((d) => d.status === "UPCOMING").length,
        },
        nextDose: nextDoseFor(schedules, now),
    };
};

const getMyMedications = async (userId) =>
    getMedicationOverview((await getPatientOrThrow(userId))._id);

const createManualSchedule = async (userId, data = {}) => {
    const errors = {};
    const patient = await getPatientOrThrow(userId);

    validateText(data, "name", 200, errors, true);
    validateText(data, "dosage", 100, errors);
    validateText(data, "instructions", 500, errors);
    validateDates(data, errors);

    let timesOfDay = data.timesOfDay;

    // A frequency like "BD" may be given instead of exact times.
    if (timesOfDay === undefined && typeof data.frequency === "string") {
        const parsed = parseFrequency(data.frequency);
        if (parsed.asNeeded) {
            errors.frequency = "Medicines taken only when needed don't need reminders";
        }
        timesOfDay = parsed.timesOfDay;
    }

    if (!errors.frequency) validateTimes(timesOfDay, errors);

    const timeZone = data.timeZone || DEFAULT_TIME_ZONE;
    if (typeof timeZone !== "string" || !isValidTimeZone(timeZone)) {
        errors.timeZone = "Unknown time zone";
    }

    const startDate = data.startDate || localDateOf(new Date(), isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE);
    if (data.endDate && data.endDate < startDate) {
        errors.endDate = "End date must be on or after the start date";
    }

    if (Object.keys(errors).length) throw httpError("Validation failed", 400, errors);

    const schedule = await MedicationSchedule.create({
        patientId: patient._id,
        name: data.name.trim(),
        dosage: data.dosage?.trim(),
        instructions: data.instructions?.trim(),
        timesOfDay: sortTimes(timesOfDay),
        timeZone,
        startDate,
        endDate: data.endDate || null,
        source: { kind: "MANUAL" },
        frequencyText: typeof data.frequency === "string" ? data.frequency.slice(0, 100) : undefined,
        effectiveFrom: new Date(),
    });

    return toScheduleView(schedule);
};

const getOwnScheduleOrThrow = async (patient, scheduleId) => {
    assertObjectId(scheduleId, "medication id");

    const schedule = await MedicationSchedule.findOne({
        _id: scheduleId,
        patientId: patient._id,
        deletedAt: null,
    });

    if (!schedule) throw httpError("Medicine not found", 404);

    return schedule;
};

// Patients can change times, dates, instructions and pause/resume. The
// name and dose of a prescribed medicine are the doctor's and stay fixed.
const updateSchedule = async (userId, scheduleId, data = {}) => {
    const patient = await getPatientOrThrow(userId);
    const schedule = await getOwnScheduleOrThrow(patient, scheduleId);
    const errors = {};
    const prescribed = schedule.source.kind === "PRESCRIPTION";

    if (prescribed && (data.name !== undefined || data.dosage !== undefined)) {
        errors.name = "The name and dose of a prescribed medicine can only be changed by your doctor";
    }

    if (!prescribed) {
        if (data.name !== undefined) validateText(data, "name", 200, errors, true);
        validateText(data, "dosage", 100, errors);
    }
    validateText(data, "instructions", 500, errors);
    validateDates(data, errors);
    if (data.timesOfDay !== undefined) validateTimes(data.timesOfDay, errors);
    if (data.active !== undefined && typeof data.active !== "boolean") {
        errors.active = "active must be true or false";
    }

    const startDate = data.startDate || schedule.startDate;
    const endDate = data.endDate === undefined ? schedule.endDate : data.endDate;
    if (endDate && endDate < startDate) {
        errors.endDate = "End date must be on or after the start date";
    }

    if (Object.keys(errors).length) throw httpError("Validation failed", 400, errors);

    const now = new Date();
    const set = {};

    if (!prescribed && data.name !== undefined) set.name = data.name.trim();
    if (!prescribed && data.dosage !== undefined) set.dosage = data.dosage?.trim();
    if (data.instructions !== undefined) set.instructions = data.instructions?.trim();
    if (data.startDate !== undefined) set.startDate = data.startDate;
    if (data.endDate !== undefined) set.endDate = data.endDate;

    if (data.timesOfDay !== undefined) {
        set.timesOfDay = sortTimes(data.timesOfDay);
        // New times apply from now on; earlier doses today aren't "missed".
        set.effectiveFrom = now;
    }

    // Any edit means the patient has checked the schedule.
    set.needsReview = false;

    if (data.active === false && schedule.active) {
        set.active = false;
        set.inactiveReason = "PAUSED";
    }

    if (data.active === true && !schedule.active) {
        if (schedule.inactiveReason && schedule.inactiveReason !== "PAUSED") {
            throw httpError("This medicine was stopped by your doctor and can't be resumed", 409);
        }

        set.active = true;
        set.inactiveReason = null;
        set.effectiveFrom = now;
    }

    // Guarded on the version we validated against, so two edits at once
    // can't interleave.
    const updated = await MedicationSchedule.findOneAndUpdate(
        { _id: schedule._id, patientId: patient._id, deletedAt: null, updatedAt: schedule.updatedAt },
        { $set: set },
        { returnDocument: "after", runValidators: true }
    );

    if (!updated) throw httpError("This medicine was changed elsewhere. Reload and try again.", 409);

    if (set.active === false || set.timesOfDay) {
        await DoseLog.deleteMany({ scheduleId: schedule._id, status: "PENDING" });
    }

    return toScheduleView(updated);
};

// Soft delete: dose history stays, so adherence over past weeks is still
// accurate.
const deleteSchedule = async (userId, scheduleId) => {
    const patient = await getPatientOrThrow(userId);
    const schedule = await getOwnScheduleOrThrow(patient, scheduleId);

    await MedicationSchedule.updateOne(
        { _id: schedule._id, deletedAt: null },
        { $set: { deletedAt: new Date(), active: false, inactiveReason: "DELETED" } }
    );
    await DoseLog.deleteMany({ scheduleId: schedule._id, status: "PENDING" });

    return { _id: schedule._id, deleted: true };
};

// { scheduleId, scheduledFor, status: TAKEN | SKIPPED, note? }
const logDose = async (user, data = {}) => {
    const patient = await getPatientOrThrow(user.userId);
    const errors = {};

    if (!mongoose.Types.ObjectId.isValid(data.scheduleId)) errors.scheduleId = "A valid scheduleId is required";
    if (!["TAKEN", "SKIPPED"].includes(data.status)) errors.status = "status must be TAKEN or SKIPPED";
    if (data.note !== undefined && (typeof data.note !== "string" || data.note.length > 300)) {
        errors.note = "Note must be text of at most 300 characters";
    }

    const scheduledFor = new Date(data.scheduledFor);
    if (Number.isNaN(scheduledFor.getTime())) errors.scheduledFor = "scheduledFor must be a date-time";

    if (Object.keys(errors).length) throw httpError("Validation failed", 400, errors);

    const schedule = await MedicationSchedule.findOne({
        _id: data.scheduleId,
        patientId: patient._id,
        deletedAt: null,
    });

    if (!schedule) throw httpError("Medicine not found", 404);

    const now = new Date();

    if (scheduledFor.getTime() > now.getTime() + EARLY_LOG_MS) {
        throw httpError("You can't record a dose that far ahead", 400);
    }
    if (scheduledFor.getTime() < now.getTime() - LOG_WINDOW_DAYS * DAY_MS) {
        throw httpError(`Doses can only be recorded for the last ${LOG_WINDOW_DAYS} days`, 400);
    }

    // Must be one of the schedule's real dose times.
    const isDose = doseInstants(schedule, scheduledFor, scheduledFor).some(
        (dose) => dose.at.getTime() === scheduledFor.getTime()
    );
    if (!isDose) throw httpError("That is not a scheduled time for this medicine", 400);

    try {
        return await DoseLog.findOneAndUpdate(
            { scheduleId: schedule._id, scheduledFor },
            {
                $set: {
                    status: data.status,
                    takenAt: data.status === "TAKEN" ? now : null,
                    note: data.note?.trim() || undefined,
                    loggedBy: user.actorUserId || user.userId,
                },
                $setOnInsert: { patientId: patient._id },
            },
            { upsert: true, returnDocument: "after", runValidators: true }
        );
    } catch (error) {
        // Two taps at once both tried to insert; the second just updates.
        if (error.code !== 11000) throw error;

        return DoseLog.findOneAndUpdate(
            { scheduleId: schedule._id, scheduledFor },
            { $set: { status: data.status, takenAt: data.status === "TAKEN" ? now : null } },
            { returnDocument: "after" }
        );
    }
};

// ---------- Adherence ----------

const percent = (taken, due) => (due ? Math.round((taken / due) * 1000) / 10 : null);

// % of due doses taken. A dose is "due" once it has been taken or skipped,
// or once its grace window has passed (the reminder sweep records those as
// MISSED). Doses during pauses or before a medicine was added never count.
const computeAdherence = async (patientId, { days } = {}, now = new Date()) => {
    const span = Math.min(365, Math.max(1, Number.parseInt(days, 10) || 30));
    const since = new Date(now.getTime() - span * DAY_MS);

    const logs = await DoseLog.find({
        patientId,
        scheduledFor: { $gte: since, $lte: now },
        status: { $in: ["TAKEN", "SKIPPED", "MISSED"] },
    }).lean();

    const schedules = await MedicationSchedule.find({ patientId }).lean();
    const scheduleById = new Map(schedules.map((s) => [String(s._id), s]));
    const timeZone = schedules[0]?.timeZone || DEFAULT_TIME_ZONE;

    const blank = () => ({ taken: 0, skipped: 0, missed: 0, due: 0 });
    const overall = blank();
    const perMedicine = new Map();
    const perDay = new Map();

    for (const log of logs) {
        const key = String(log.scheduleId);
        const day = localDateOf(log.scheduledFor, timeZone);
        const field = log.status.toLowerCase();

        if (!perMedicine.has(key)) perMedicine.set(key, blank());
        if (!perDay.has(day)) perDay.set(day, blank());

        for (const bucket of [overall, perMedicine.get(key), perDay.get(day)]) {
            bucket[field] += 1;
            bucket.due += 1;
        }
    }

    const medicines = [...perMedicine.entries()]
        .map(([scheduleId, counts]) => {
            const schedule = scheduleById.get(scheduleId);
            return {
                scheduleId,
                name: schedule?.name || "Medicine",
                dosage: schedule?.dosage,
                active: Boolean(schedule?.active),
                ...counts,
                percent: percent(counts.taken, counts.due),
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

    const daily = [...perDay.entries()]
        .map(([date, counts]) => ({ date, ...counts, percent: percent(counts.taken, counts.due) }))
        .sort((a, b) => a.date.localeCompare(b.date));

    return {
        days: span,
        from: since,
        to: now,
        overall: { ...overall, percent: percent(overall.taken, overall.due) },
        medicines,
        daily,
    };
};

const getMyAdherence = async (userId, query = {}) =>
    computeAdherence((await getPatientOrThrow(userId))._id, query);

// Doctor with PRESCRIPTIONS consent; every read is logged (D7).
const getAdherenceForDoctor = async (doctorUserId, patientId, query = {}, ip) => {
    assertObjectId(patientId, "patientId");

    const grant = await authorizeDoctorAccess(doctorUserId, patientId, "PRESCRIPTIONS", {
        action: "VIEW_ADHERENCE",
        ip,
    });

    if (!grant) {
        throw httpError("You do not have the patient's consent to view their medicines", 403);
    }

    const [adherence, schedules] = await Promise.all([
        computeAdherence(patientId, query),
        listSchedules(patientId),
    ]);

    return { ...adherence, schedules: schedules.map(toScheduleView) };
};

module.exports = {
    DEFAULT_TIME_ZONE,
    MISSED_AFTER_MS,
    addDays,
    doseInstants,
    scheduleFromMedicine,
    createSchedulesFromPrescription,
    deactivateSchedulesForPrescription,
    getMedicationOverview,
    getMyMedications,
    createManualSchedule,
    updateSchedule,
    deleteSchedule,
    logDose,
    computeAdherence,
    getMyAdherence,
    getAdherenceForDoctor,
};
