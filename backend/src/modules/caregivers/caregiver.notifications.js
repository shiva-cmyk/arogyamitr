// Tells a patient's caregivers about events they signed up for. Like every
// notification trigger, these never throw: a failed caregiver alert must
// not undo the SOS, reading or sweep that caused it.
const { CaregiverLink, CaregiverAlert } = require("./caregiver.model");
const Patient = require("../patients/patient.model");
const User = require("../auth/auth.model");
const { notify } = require("../notifications/notification.service");

// Accepted (so caregiverUserId is set) and not expired.
const activeLinkFilter = (now = new Date()) => ({
    status: "ACTIVE",
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
});

// Claims a one-off alert. Returns false if it was already sent (here or by
// another server instance).
const claimOnce = async (key, patientId) => {
    try {
        await CaregiverAlert.create({ key, patientId });
        return true;
    } catch (error) {
        if (error.code === 11000) return false;
        throw error;
    }
};

const patientName = async (patientId) => {
    const patient = await Patient.findById(patientId).select("userId").lean();
    const user = patient && (await User.findById(patient.userId).select("name").lean());
    return user?.name || "Someone you care for";
};

// payload: { type, title, body?, priority?, data? }. `title` may be a
// function of the patient's name.
const notifyCaregivers = async (
    patientId,
    scope,
    payload,
    { dedupeKey, excludeUserIds = [] } = {}
) => {
    try {
        const links = await CaregiverLink.find({
            patientId,
            scopes: scope,
            ...activeLinkFilter(),
        })
            .select("caregiverUserId")
            .lean();

        const excluded = new Set(excludeUserIds.filter(Boolean).map(String));
        const recipients = [
            ...new Set(links.map((link) => String(link.caregiverUserId))),
        ].filter((id) => !excluded.has(id));

        if (recipients.length === 0) return 0;

        if (dedupeKey && !(await claimOnce(dedupeKey, patientId))) return 0;

        const name = await patientName(patientId);
        const title = typeof payload.title === "function" ? payload.title(name) : payload.title;
        const body = typeof payload.body === "function" ? payload.body(name) : payload.body;

        for (const userId of recipients) {
            await notify(userId, {
                type: payload.type,
                title,
                body,
                priority: payload.priority,
                data: { patientId, caregiver: true, ...(payload.data || {}) },
            });
        }

        return recipients.length;
    } catch (error) {
        console.error(`Caregiver notification ${payload?.type} failed:`, error.message);
        return 0;
    }
};

const SOS_STEPS = {
    REQUESTED: {
        key: "raised",
        type: "CAREGIVER_SOS_RAISED",
        priority: "CRITICAL",
        title: (name) => `🚨 ${name} raised an SOS`,
    },
    HOSPITAL_ACCEPTED: {
        key: "accepted",
        type: "CAREGIVER_SOS_ACCEPTED",
        priority: "CRITICAL",
        title: (name) => `A hospital accepted ${name}'s SOS`,
    },
    COMPLETED: {
        key: "completed",
        type: "CAREGIVER_SOS_COMPLETED",
        priority: "HIGH",
        title: (name) => `${name}'s emergency is complete`,
    },
    CANCELLED: {
        key: "cancelled",
        type: "CAREGIVER_SOS_CANCELLED",
        priority: "HIGH",
        title: (name) => `${name}'s SOS was cancelled`,
    },
};

// Called on every emergency status change; each step goes out once.
const notifyCaregiversOfEmergency = async (emergency) => {
    try {
        const step = SOS_STEPS[emergency.status];
        if (!step) return 0;

        let body;
        const raisedBy = emergency.raisedBy?._id || emergency.raisedBy;

        if (step.key === "raised" && raisedBy) {
            const guardian = await User.findById(raisedBy).select("name").lean();
            body = (name) => `Raised by ${guardian?.name || "their guardian"} for ${name}.`;
        } else if (step.key === "raised") {
            body = "Call them now. If you can't reach them, call 108 or 112.";
        }

        return await notifyCaregivers(
            emergency.patientId?._id || emergency.patientId,
            "RECEIVE_SOS",
            {
                type: step.type,
                title: step.title,
                body,
                priority: step.priority,
                data: { emergencyId: emergency._id, emergencyType: emergency.emergencyType },
            },
            {
                dedupeKey: `sos:${emergency._id}:${step.key}`,
                excludeUserIds: [raisedBy],
            }
        );
    } catch (error) {
        console.error("Caregiver SOS notification failed:", error.message);
        return 0;
    }
};

const notifyCaregiversOfVitalAlert = (patientId, alert) =>
    notifyCaregivers(patientId, "VIEW_ALERTS", {
        type: "CAREGIVER_VITAL_ALERT",
        title: (name) => `${alert.severity === "CRITICAL" ? "Urgent: " : ""}${name}: ${alert.message}`,
        body:
            alert.severity === "CRITICAL"
                ? "Check on them now. If they feel unwell, call 108 or 112."
                : "You may want to check in with them.",
        priority: alert.severity === "CRITICAL" ? "CRITICAL" : "HIGH",
        data: { alertId: alert._id },
    });

const notifyCaregiversOfMissedDoses = (patientId, date, missedCount) =>
    notifyCaregivers(
        patientId,
        "VIEW_MEDICATIONS",
        {
            type: "CAREGIVER_MISSED_DOSES",
            title: (name) => `${name} has missed ${missedCount} doses today`,
            body: "A gentle reminder from you may help.",
            priority: "HIGH",
            data: { date },
        },
        { dedupeKey: `missed:${patientId}:${date}` }
    );

module.exports = {
    activeLinkFilter,
    notifyCaregivers,
    notifyCaregiversOfEmergency,
    notifyCaregiversOfVitalAlert,
    notifyCaregiversOfMissedDoses,
};
