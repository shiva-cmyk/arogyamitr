const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const { CAREGIVER_SCOPES, MAX_DURATION_DAYS, CaregiverLink } = require("./caregiver.model");
const { activeLinkFilter } = require("./caregiver.notifications");
const Patient = require("../patients/patient.model");
const User = require("../auth/auth.model");
const Appointment = require("../appointments/appointment.model");
const Emergency = require("../emergencies/emergency.model");
const { AccessLog } = require("../consents/consent.model");
const { VitalAlert } = require("../vitals/vital.model");
const { summarizeVitals } = require("../vitals/vital.service");
const { getMedicationOverview, computeAdherence } = require("../medications/medication.service");
const { notify } = require("../notifications/notification.service");
const { msg } = require("../../i18n");
const { pickFields } = require("../../utils/pickFields");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_DEPENDANTS = 10;

const ACTIVE_EMERGENCY_STATUSES = [
    "REQUESTED",
    "HOSPITAL_ACCEPTED",
    "AMBULANCE_ASSIGNED",
    "AMBULANCE_DISPATCHED",
    "ARRIVING",
    "PATIENT_PICKED_UP",
    "HOSPITAL_ARRIVED",
];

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

const getUserOrThrow = async (userId) => {
    const user = await User.findById(userId).select("name email phone role").lean();
    if (!user) throw httpError("Account not found", 404);
    return user;
};

// "EXPIRED" is derived, so the stored record never goes stale.
const effectiveStatus = (link, now = new Date()) =>
    link.status === "ACTIVE" && link.expiresAt && link.expiresAt <= now ? "EXPIRED" : link.status;

const withStatus = (link) => ({ ...link, effectiveStatus: effectiveStatus(link) });

// ---------- Invitations (the person being cared for) ----------

const validateInvitation = ({ email, relationship, scopes, durationDays }) => {
    const errors = {};

    if (typeof email !== "string" || !EMAIL_PATTERN.test(email.trim()) || email.length > 200) {
        errors.email = "A valid email address is required";
    }

    if (relationship !== undefined && (typeof relationship !== "string" || relationship.length > 60)) {
        errors.relationship = "Relationship must be text of at most 60 characters";
    }

    if (
        !Array.isArray(scopes) ||
        scopes.length === 0 ||
        !scopes.every((scope) => CAREGIVER_SCOPES.includes(scope))
    ) {
        errors.scopes = `Scopes must be a non-empty list of: ${CAREGIVER_SCOPES.join(", ")}`;
    }

    if (
        durationDays !== undefined &&
        durationDays !== null &&
        (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > MAX_DURATION_DAYS)
    ) {
        errors.durationDays = `Duration must be 1-${MAX_DURATION_DAYS} days, or empty for no expiry`;
    }

    if (Object.keys(errors).length) throw httpError("Validation failed", 400, errors);
};

const inviteCaregiver = async (userId, input = {}) => {
    validateInvitation(input);

    const patient = await getPatientOrThrow(userId);
    const me = await getUserOrThrow(userId);
    const email = input.email.trim().toLowerCase();

    if (email === me.email) throw httpError("You can't invite yourself", 400);

    const open = await CaregiverLink.findOne({
        patientId: patient._id,
        inviteeEmail: email,
        status: { $in: ["PENDING", "ACTIVE"] },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
    });

    if (open) {
        throw httpError(
            open.status === "PENDING"
                ? "You have already invited this person"
                : "This person is already one of your caregivers",
            409
        );
    }

    const link = await CaregiverLink.create({
        patientId: patient._id,
        patientUserId: userId,
        inviteeEmail: email,
        relationship: input.relationship?.trim() || undefined,
        scopes: [...new Set(input.scopes)],
        durationDays: input.durationDays ?? null,
    });

    // Tell the invitee if they already have an account. The response is
    // the same either way, so inviting never reveals who is registered.
    const invitee = await User.findOne({ email, role: "PATIENT", isActive: true }).select("_id").lean();
    if (invitee) {
        await notify(invitee._id, {
            type: "CAREGIVER_INVITATION",
            title: msg("caregiver.invitation.title", { name: me.name }),
            body: msg("caregiver.invitation.body"),
            data: { linkId: link._id },
        });
    }

    return link;
};

// Caregivers of the signed-in patient (all statuses, newest first).
const listMyCaregivers = async (userId) => {
    const patient = await getPatientOrThrow(userId);

    const links = await CaregiverLink.find({ patientId: patient._id })
        .populate("caregiverUserId", "name email phone")
        .sort({ createdAt: -1 })
        .lean();

    return links.map(withStatus);
};

// Invitations addressed to my email (also those sent before I signed up).
const listInvitationsForMe = async (userId) => {
    const me = await getUserOrThrow(userId);

    const links = await CaregiverLink.find({ inviteeEmail: me.email, status: "PENDING" })
        .populate("patientUserId", "name")
        .sort({ createdAt: -1 })
        .lean();

    return links.map((link) => ({
        _id: link._id,
        from: { name: link.patientUserId?.name },
        relationship: link.relationship,
        scopes: link.scopes,
        durationDays: link.durationDays,
        createdAt: link.createdAt,
    }));
};

const respondToInvitation = async (userId, linkId, action) => {
    assertObjectId(linkId, "invitation id");

    const me = await getUserOrThrow(userId);

    if (me.role !== "PATIENT") throw httpError("Only patient accounts can be caregivers", 403);

    const now = new Date();
    const link = await CaregiverLink.findOne({ _id: linkId, inviteeEmail: me.email, status: "PENDING" });

    if (!link) throw httpError("Invitation not found or already answered", 404);

    if (String(link.patientUserId) === String(userId)) {
        throw httpError("You can't be your own caregiver", 400);
    }

    const set =
        action === "accept"
            ? {
                status: "ACTIVE",
                caregiverUserId: userId,
                acceptedAt: now,
                expiresAt: link.durationDays ? new Date(now.getTime() + link.durationDays * 86400000) : null,
            }
            : { status: "DECLINED", declinedAt: now };

    // Guarded on PENDING, so a double tap can't accept twice.
    const updated = await CaregiverLink.findOneAndUpdate(
        { _id: link._id, status: "PENDING" },
        { $set: set },
        { returnDocument: "after" }
    );

    if (!updated) throw httpError("Invitation was already answered", 409);

    await notify(updated.patientUserId, {
        type: action === "accept" ? "CAREGIVER_ACCEPTED" : "CAREGIVER_DECLINED",
        title: msg(
            action === "accept" ? "caregiver.accepted.title" : "caregiver.declined.title",
            { name: me.name }
        ),
        data: { linkId: updated._id },
    });

    return updated;
};

// Either side can end the link: the patient revokes access, or the
// caregiver steps down.
const revokeLink = async (userId, linkId) => {
    assertObjectId(linkId, "caregiver link id");

    const link = await CaregiverLink.findById(linkId);

    const isPatient = link && String(link.patientUserId) === String(userId);
    const isCaregiver = link && link.caregiverUserId && String(link.caregiverUserId) === String(userId);

    if (!link || (!isPatient && !isCaregiver)) throw httpError("Caregiver link not found", 404);

    const updated = await CaregiverLink.findOneAndUpdate(
        { _id: link._id, status: { $in: ["PENDING", "ACTIVE"] } },
        {
            $set: {
                status: "REVOKED",
                revokedAt: new Date(),
                revokedBy: isPatient ? "PATIENT" : "CAREGIVER",
            },
        },
        { returnDocument: "after" }
    );

    if (!updated) throw httpError("This link has already ended", 409);

    const other = isPatient ? updated.caregiverUserId : updated.patientUserId;
    const me = await getUserOrThrow(userId);
    await notify(other, {
        type: "CAREGIVER_LINK_ENDED",
        title: msg(
            isPatient ? "caregiver.linkEnded.byPatient.title" : "caregiver.linkEnded.byCaregiver.title",
            { name: me.name }
        ),
        data: { linkId: updated._id },
    });

    return updated;
};

// ---------- Caregiver reads (scoped, every read logged) ----------

const getActiveLinkOrThrow = async (caregiverUserId, patientId) => {
    assertObjectId(patientId, "patientId");

    const link = await CaregiverLink.findOne({
        caregiverUserId,
        patientId,
        ...activeLinkFilter(),
    }).lean();

    if (!link) throw httpError("You are not a caregiver for this person", 403);

    return link;
};

const logCaregiverRead = (link, caregiverUserId, scopes, action, ip) =>
    AccessLog.create({
        patientId: link.patientId,
        actorUserId: caregiverUserId,
        actorRole: "CAREGIVER",
        caregiverLinkId: link._id,
        scopes,
        action,
        ip,
    });

const assertScope = (link, scope) => {
    if (!link.scopes.includes(scope)) {
        throw httpError("This person hasn't shared that with you", 403);
    }
};

const SUMMARY_VITALS = ["HEART_RATE", "BLOOD_PRESSURE", "SPO2", "BLOOD_GLUCOSE", "TEMPERATURE", "STEPS"];

const personSummary = async (link, now = new Date()) => {
    const has = (scope) => link.scopes.includes(scope);
    const patient = await Patient.findById(link.patientId).populate("userId", "name phone").lean();

    const summary = {
        linkId: link._id,
        patientId: link.patientId,
        name: patient?.userId?.name,
        phone: patient?.userId?.phone,
        relationship: link.relationship,
        scopes: link.scopes,
        expiresAt: link.expiresAt,
    };

    const [vitals, alerts, medicines, emergency] = await Promise.all([
        has("VIEW_VITALS") ? summarizeVitals(link.patientId, { days: 7 }) : null,
        has("VIEW_ALERTS")
            ? VitalAlert.find({ patientId: link.patientId, status: "OPEN" })
                .select("type message severity reading measuredAt createdAt")
                .sort({ createdAt: -1 })
                .limit(5)
                .lean()
            : null,
        has("VIEW_MEDICATIONS") ? getMedicationOverview(link.patientId, now) : null,
        has("RECEIVE_SOS")
            ? Emergency.findOne({ patientId: link.patientId, status: { $in: ACTIVE_EMERGENCY_STATUSES } })
                .select("status emergencyType createdAt hospitalId routingStatus")
                .populate("hospitalId", "hospitalName phone")
                .sort({ createdAt: -1 })
                .lean()
            : null,
    ]);

    if (vitals) {
        summary.latestVitals = vitals
            .filter((v) => v.latest && SUMMARY_VITALS.includes(v.type))
            .map((v) => ({ type: v.type, unit: v.unit, ...v.latest }));
    }
    if (alerts) summary.openAlerts = alerts;
    if (medicines) {
        summary.todayDoses = { ...medicines.summary, nextDose: medicines.nextDose };
    }
    if (has("RECEIVE_SOS")) summary.activeEmergency = emergency;

    return summary;
};

const listPeopleICareFor = async (caregiverUserId, ip) => {
    const links = await CaregiverLink.find({ caregiverUserId, ...activeLinkFilter() }).lean();
    const people = [];

    for (const link of links) {
        people.push(await personSummary(link));
        await logCaregiverRead(link, caregiverUserId, link.scopes, "CAREGIVER_VIEW_SUMMARY", ip);
    }

    return people;
};

const getPerson = async (caregiverUserId, patientId, ip) => {
    const link = await getActiveLinkOrThrow(caregiverUserId, patientId);
    const summary = await personSummary(link);

    await logCaregiverRead(link, caregiverUserId, link.scopes, "CAREGIVER_VIEW_SUMMARY", ip);

    return summary;
};

// One reader per scope: GET /api/caregivers/people/:patientId/<section>
const SECTIONS = {
    vitals: {
        scope: "VIEW_VITALS",
        read: (patientId, query) => summarizeVitals(patientId, query),
    },
    alerts: {
        scope: "VIEW_ALERTS",
        read: (patientId) =>
            VitalAlert.find({ patientId })
                .select("-acknowledgedBy")
                .sort({ createdAt: -1 })
                .limit(100)
                .lean(),
    },
    medications: {
        scope: "VIEW_MEDICATIONS",
        read: async (patientId, query) => ({
            ...(await getMedicationOverview(patientId)),
            adherence: await computeAdherence(patientId, query),
        }),
    },
    appointments: {
        scope: "VIEW_APPOINTMENTS",
        read: (patientId) =>
            Appointment.find({ patientId })
                .select("appointmentDate status reason doctorId hospitalId")
                .populate({ path: "doctorId", select: "userId specialization", populate: { path: "userId", select: "name" } })
                .populate("hospitalId", "hospitalName address phone")
                .sort({ appointmentDate: -1 })
                .limit(50)
                .lean(),
    },
    emergencies: {
        scope: "RECEIVE_SOS",
        read: (patientId) =>
            Emergency.find({ patientId })
                .select("status emergencyType createdAt completedAt cancelledAt hospitalId routingStatus raisedBy")
                .populate("hospitalId", "hospitalName phone address")
                .populate("raisedBy", "name")
                .sort({ createdAt: -1 })
                .limit(20)
                .lean(),
    },
};

const getPersonSection = async (caregiverUserId, patientId, section, query = {}, ip) => {
    const reader = SECTIONS[section];
    if (!reader) throw httpError("Unknown section", 404);

    const link = await getActiveLinkOrThrow(caregiverUserId, patientId);
    assertScope(link, reader.scope);

    const data = await reader.read(link.patientId, query);

    await logCaregiverRead(link, caregiverUserId, [reader.scope], `CAREGIVER_VIEW_${section.toUpperCase()}`, ip);

    return data;
};

// ---------- Dependants (profiles a guardian manages) ----------

const DEPENDANT_PROFILE_FIELDS = [
    "dateOfBirth",
    "gender",
    "bloodGroup",
    "height",
    "weight",
    "address",
    "emergencyContact",
    "allergies",
    "medicalHistory",
];

const toDependantView = (patient) => ({
    _id: patient._id,
    name: patient.userId?.name,
    relationship: patient.relationshipToGuardian,
    dateOfBirth: patient.dateOfBirth,
    gender: patient.gender,
    bloodGroup: patient.bloodGroup,
    allergies: patient.allergies,
    createdAt: patient.createdAt,
});

const listDependants = async (guardianUserId) => {
    const dependants = await Patient.find({ managedBy: guardianUserId })
        .populate("userId", "name")
        .sort({ createdAt: 1 })
        .lean();

    return dependants.map(toDependantView);
};

// Creates a dependant: a Patient record managed by the guardian, with its
// own User so every existing "patient name" lookup works. That User is
// inactive and has an unknowable password, so nobody can sign in as it.
const createDependant = async (guardianUserId, input = {}) => {
    const errors = {};
    const name = typeof input.name === "string" ? input.name.trim() : "";

    if (name.length < 2 || name.length > 100) errors.name = "Name must be 2-100 characters";
    if (
        input.relationship !== undefined &&
        (typeof input.relationship !== "string" || input.relationship.length > 60)
    ) {
        errors.relationship = "Relationship must be text of at most 60 characters";
    }

    if (Object.keys(errors).length) throw httpError("Validation failed", 400, errors);

    const guardian = await getUserOrThrow(guardianUserId);
    if (guardian.role !== "PATIENT") throw httpError("Only patient accounts can add dependants", 403);

    const count = await Patient.countDocuments({ managedBy: guardianUserId });
    if (count >= MAX_DEPENDANTS) throw httpError(`You can manage at most ${MAX_DEPENDANTS} dependants`, 400);

    const profile = pickFields(input, DEPENDANT_PROFILE_FIELDS);
    // Without a phone of their own, the guardian is who to call.
    profile.emergencyContact ||= {
        name: guardian.name,
        relationship: "Guardian",
        phone: guardian.phone,
    };

    const user = await User.create({
        name,
        email: `dependant-${crypto.randomUUID()}@managed.arogya.invalid`,
        password: await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10),
        role: "PATIENT",
        phone: guardian.phone,
        isActive: false,
    });

    try {
        const patient = await Patient.create({
            ...profile,
            userId: user._id,
            managedBy: guardianUserId,
            relationshipToGuardian: input.relationship?.trim() || undefined,
        });

        return toDependantView({ ...patient.toObject(), userId: { name } });
    } catch (error) {
        await User.deleteOne({ _id: user._id });

        if (error.name === "ValidationError") {
            throw httpError(
                "Validation failed",
                400,
                Object.fromEntries(Object.entries(error.errors).map(([k, v]) => [k, v.message]))
            );
        }

        throw error;
    }
};

const updateDependant = async (guardianUserId, patientId, input = {}) => {
    assertObjectId(patientId, "patientId");

    const patient = await Patient.findOne({ _id: patientId, managedBy: guardianUserId });
    if (!patient) throw httpError("Dependant not found", 404);

    const errors = {};
    if (input.name !== undefined && (typeof input.name !== "string" || input.name.trim().length < 2 || input.name.length > 100)) {
        errors.name = "Name must be 2-100 characters";
    }
    if (input.relationship !== undefined && (typeof input.relationship !== "string" || input.relationship.length > 60)) {
        errors.relationship = "Relationship must be text of at most 60 characters";
    }
    if (Object.keys(errors).length) throw httpError("Validation failed", 400, errors);

    if (input.name !== undefined) {
        await User.updateOne({ _id: patient.userId }, { $set: { name: input.name.trim() } });
    }
    if (input.relationship !== undefined) {
        patient.relationshipToGuardian = input.relationship.trim();
        await patient.save();
    }

    await patient.populate("userId", "name");
    return toDependantView(patient.toObject());
};

module.exports = {
    inviteCaregiver,
    listMyCaregivers,
    listInvitationsForMe,
    respondToInvitation,
    revokeLink,
    listPeopleICareFor,
    getPerson,
    getPersonSection,
    listDependants,
    createDependant,
    updateDependant,
};
