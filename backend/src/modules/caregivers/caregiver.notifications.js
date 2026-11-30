// Tells a patient's caregivers about events they signed up for. Like every
// notification trigger, these never throw: a failed caregiver alert must
// not undo the SOS, reading or sweep that caused it.
//
// Texts are i18n messages rendered in each caregiver's own language; the
// recipients' languages are loaded in one query, not one per caregiver.
const { CaregiverLink, CaregiverAlert } = require("./caregiver.model");
const Patient = require("../patients/patient.model");
const User = require("../auth/auth.model");
const { notify } = require("../notifications/notification.service");
const { msg, isMessage, languagesFor } = require("../../i18n");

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

// The patient's name, or a translatable stand-in.
const patientName = async (patientId) => {
    const patient = await Patient.findById(patientId).select("userId").lean();
    const user = patient && (await User.findById(patient.userId).select("name").lean());
    return user?.name || msg("caregiver.someoneYouCareFor");
};

// Adds the patient's name to a message's params ({{name}}).
const withName = (value, name) =>
    isMessage(value) ? msg(value.key, { ...(value.params || {}), name }) : value;

// payload: { type, title, body?, priority?, data? }. `title` and `body` are
// i18n messages (or plain strings); messages get the patient's name as
// {{name}}.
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
        const title = withName(payload.title, name);
        const body = withName(payload.body, name);
        const languages = await languagesFor(recipients);

        for (const userId of recipients) {
            await notify(
                userId,
                {
                    type: payload.type,
                    title,
                    body,
                    priority: payload.priority,
                    data: { patientId, caregiver: true, ...(payload.data || {}) },
                },
                { language: languages.get(userId) }
            );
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
        title: "caregiver.sos.raised.title",
    },
    HOSPITAL_ACCEPTED: {
        key: "accepted",
        type: "CAREGIVER_SOS_ACCEPTED",
        priority: "CRITICAL",
        title: "caregiver.sos.accepted.title",
    },
    COMPLETED: {
        key: "completed",
        type: "CAREGIVER_SOS_COMPLETED",
        priority: "HIGH",
        title: "caregiver.sos.completed.title",
    },
    CANCELLED: {
        key: "cancelled",
        type: "CAREGIVER_SOS_CANCELLED",
        priority: "HIGH",
        title: "caregiver.sos.cancelled.title",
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
            body = msg("caregiver.sos.raisedByGuardian.body", {
                guardian: guardian?.name || msg("caregiver.theirGuardian"),
            });
        } else if (step.key === "raised") {
            body = msg("caregiver.sos.raised.body");
        }

        return await notifyCaregivers(
            emergency.patientId?._id || emergency.patientId,
            "RECEIVE_SOS",
            {
                type: step.type,
                title: msg(step.title),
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

// The alert's text for any reader, e.g. "Blood pressure 190/125 mmHg is
// outside the safe range" (alert.message keeps the English original).
const vitalAlertMessage = (alert) =>
    msg("vitals.alert.message", {
        vital: msg(`vitals.type.${alert.type}`),
        reading: alert.reading,
    });

const notifyCaregiversOfVitalAlert = (patientId, alert) => {
    const critical = alert.severity === "CRITICAL";

    return notifyCaregivers(patientId, "VIEW_ALERTS", {
        type: "CAREGIVER_VITAL_ALERT",
        title: msg(
            critical ? "caregiver.vitalAlert.critical.title" : "caregiver.vitalAlert.warning.title",
            { alert: vitalAlertMessage(alert) }
        ),
        body: msg(critical ? "caregiver.vitalAlert.critical.body" : "caregiver.vitalAlert.warning.body"),
        priority: critical ? "CRITICAL" : "HIGH",
        data: { alertId: alert._id },
    });
};

const notifyCaregiversOfMissedDoses = (patientId, date, missedCount) =>
    notifyCaregivers(
        patientId,
        "VIEW_MEDICATIONS",
        {
            type: "CAREGIVER_MISSED_DOSES",
            title: msg("caregiver.missedDoses.title", { count: missedCount }),
            body: msg("caregiver.missedDoses.body"),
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
    vitalAlertMessage,
};
