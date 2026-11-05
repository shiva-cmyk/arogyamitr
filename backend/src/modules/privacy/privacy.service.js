// DPDP Act 2023 data-principal rights: access (export) and erasure.
// Retention rationale for what erasure keeps is in docs/SECURITY.md.
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const PrivacyRequest = require("./privacy.model");
const User = require("../auth/auth.model");
const Session = require("../auth/session.model");
const { LoginThrottle, PasswordReset } = require("../auth/accountSecurity.model");
const { revokeAllSessions, listSessions, sha256 } = require("../auth/session.service");
const Patient = require("../patients/patient.model");
const Appointment = require("../appointments/appointment.model");
const Prescription = require("../prescriptions/prescription.model");
const Report = require("../reports/report.model");
const MedicalReport = require("../medicalReports/medicalReport.model");
const Emergency = require("../emergencies/emergency.model");
const Notification = require("../notifications/notification.model");
const { notify } = require("../notifications/notification.service");
const { AccessGrant, AccessLog } = require("../consents/consent.model");
const { Vital, AlertRule, VitalAlert } = require("../vitals/vital.model");
const { storage } = require("../../services/storage");
const { sendEmail, appUrl } = require("../../services/email");
const { erasureCoolingOffDays, PRIVACY_NOTICE_VERSION } = require("../../config/privacy");
const { logger } = require("../../utils/logger");

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const toJSON = (docs) => docs.map((doc) => (doc.toJSON ? doc.toJSON() : doc));

// ---------- Export (right to access) ----------

const exportUserData = async (userId) => {
    const user = await User.findById(userId).select(
        "-password -tokenVersion -__v"
    );

    if (!user || user.deletedAt) {
        throw httpError("Account not found", 404);
    }

    const patient = await Patient.findOne({ userId });
    const patientId = patient?._id;

    const [
        appointments,
        prescriptions,
        reports,
        vitals,
        vitalAlerts,
        alertRules,
        grants,
        accessLog,
        emergencies,
        notifications,
        sessions,
        requests,
    ] = await Promise.all([
        patientId
            ? Appointment.find({ patientId })
                .populate({ path: "doctorId", select: "specialization userId", populate: { path: "userId", select: "name" } })
                .populate("hospitalId", "hospitalName")
                .sort({ appointmentDate: -1 })
            : [],
        patientId
            ? Prescription.find({ patientId })
                .populate({ path: "doctorId", select: "specialization userId", populate: { path: "userId", select: "name" } })
                .populate("hospitalId", "hospitalName")
                .sort({ prescriptionDate: -1 })
            : [],
        patientId ? Report.find({ patientId }).sort({ reportDate: -1 }) : [],
        patientId ? Vital.find({ patientId }).sort({ measuredAt: -1 }).lean() : [],
        patientId ? VitalAlert.find({ patientId }).sort({ createdAt: -1 }).lean() : [],
        patientId ? AlertRule.find({ patientId }).lean() : [],
        patientId
            ? AccessGrant.find({ patientId })
                .populate({ path: "doctorId", select: "specialization userId", populate: { path: "userId", select: "name" } })
                .sort({ createdAt: -1 })
                .lean()
            : [],
        patientId
            ? AccessLog.find({ patientId })
                .populate({ path: "doctorId", select: "specialization userId", populate: { path: "userId", select: "name" } })
                // Viewers' IP addresses are their personal data, not yours.
                .select("-ip")
                .sort({ createdAt: -1 })
                .lean()
            : [],
        patientId
            ? Emergency.find({ patientId }).populate("hospitalId", "hospitalName").sort({ createdAt: -1 }).lean()
            : [],
        Notification.find({ userId }).sort({ createdAt: -1 }).lean(),
        listSessions(userId),
        PrivacyRequest.find({ userId }).sort({ createdAt: -1 }).lean(),
    ]);

    await PrivacyRequest.create({
        userId,
        type: "EXPORT",
        status: "COMPLETED",
        completedAt: new Date(),
    });

    logger.info("personal data exported", { event: "privacy.export", userId: String(userId) });

    return {
        format: "arogya-mitra-export",
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        notes: [
            "This file contains the personal data Arogya Mitra holds about you, as required by the Digital Personal Data Protection Act, 2023.",
            "Uploaded report files are not embedded; download each one from the app (Reports) while signed in.",
        ],
        account: {
            ...user.toJSON(),
            currentPrivacyNoticeVersion: PRIVACY_NOTICE_VERSION,
        },
        profile: patient ? patient.toJSON() : null,
        appointments: toJSON(appointments),
        prescriptions: toJSON(prescriptions),
        reports: toJSON(reports),
        vitals,
        vitalAlerts,
        vitalAlertRules: alertRules,
        sharing: {
            grants,
            accessLog,
        },
        emergencies,
        notifications,
        sessions,
        privacyRequests: requests,
    };
};

// ---------- Erasure (right to erasure) ----------

const listRequests = (userId) =>
    PrivacyRequest.find({ userId }).sort({ createdAt: -1 }).limit(50);

const requestErasure = async (userId, { reason } = {}) => {
    if (reason !== undefined && (typeof reason !== "string" || reason.length > 500)) {
        const error = httpError("Validation failed", 400);
        error.details = { reason: "Reason must be text of at most 500 characters" };
        throw error;
    }

    const user = await User.findById(userId);

    if (!user || user.deletedAt) {
        throw httpError("Account not found", 404);
    }

    const open = await PrivacyRequest.findOne({
        userId,
        type: "ERASURE",
        status: { $in: ["PENDING", "PROCESSING"] },
    });

    if (open) {
        throw httpError("You already have a deletion request in progress", 409);
    }

    const scheduledFor = new Date(Date.now() + erasureCoolingOffDays() * 86400000);

    let request;

    try {
        request = await PrivacyRequest.create({
            userId,
            type: "ERASURE",
            status: "PENDING",
            reason: reason?.trim() || undefined,
            scheduledFor,
        });
    } catch (error) {
        if (error.code === 11000) {
            throw httpError("You already have a deletion request in progress", 409);
        }
        throw error;
    }

    const when = scheduledFor.toUTCString();

    await notify(userId, {
        type: "ACCOUNT_DELETION_SCHEDULED",
        title: "Account deletion scheduled",
        body: `Your account and health data will be deleted after ${when}. You can cancel before then in Privacy & sharing.`,
        priority: "HIGH",
        data: { privacyRequestId: request._id },
    });

    sendEmail({
        to: user.email,
        tag: "erasure-scheduled",
        subject: "Your Arogya Mitra account is scheduled for deletion",
        text:
            `Hello ${user.name},\n\n` +
            `We received a request to delete your Arogya Mitra account. It will be deleted after ${when}.\n\n` +
            `If you change your mind, or didn't ask for this, cancel it in Privacy & sharing: ${appUrl()}/patient/privacy\n`,
    });

    logger.info("erasure requested", { event: "privacy.erasure_requested", userId: String(userId) });

    return request;
};

const cancelRequest = async (userId, requestId) => {
    if (!mongoose.Types.ObjectId.isValid(requestId)) {
        throw httpError("Invalid request id", 400);
    }

    const request = await PrivacyRequest.findOneAndUpdate(
        { _id: requestId, userId, type: "ERASURE", status: "PENDING" },
        { $set: { status: "CANCELLED", cancelledAt: new Date() } },
        { returnDocument: "after" }
    );

    if (!request) {
        throw httpError("No pending deletion request found", 404);
    }

    await notify(userId, {
        type: "ACCOUNT_DELETION_CANCELLED",
        title: "Account deletion cancelled",
        body: "Your account will not be deleted.",
        data: { privacyRequestId: request._id },
    });

    logger.info("erasure cancelled", { event: "privacy.erasure_cancelled", userId: String(userId) });

    return request;
};

// Rounds a [lng, lat] to ~1 km so a retained SOS record no longer pinpoints
// where the person was.
const coarsen = (coordinates = []) =>
    coordinates.map((value) => Math.round(value * 100) / 100);

// Erases the account's personal data. Idempotent: safe to run again after a
// partial failure. Returns counts for the request's summary.
const eraseAccount = async (userId) => {
    const summary = {};
    const user = await User.findById(userId);

    if (!user) {
        return { userMissing: true };
    }

    const originalEmail = user.deletedAt ? null : user.email;
    const originalName = user.name;
    const patient = await Patient.findOne({ userId });

    if (patient) {
        const patientId = patient._id;

        // Uploaded files first: once the records are gone, so are their keys.
        const reports = await Report.find({ patientId }).select("+storageKey").lean();
        let filesDeleted = 0;

        for (const report of reports) {
            if (report.storageKey) {
                await storage.remove(report.storageKey);
                filesDeleted += 1;
            }
        }

        summary.filesDeleted = filesDeleted;
        summary.reportsDeleted = (await Report.deleteMany({ patientId })).deletedCount;
        summary.legacyReportsDeleted = (await MedicalReport.deleteMany({ patientId })).deletedCount;
        summary.vitalsDeleted = (await Vital.deleteMany({ patientId })).deletedCount;
        summary.vitalAlertsDeleted = (await VitalAlert.deleteMany({ patientId })).deletedCount;
        await AlertRule.deleteMany({ patientId });
        summary.accessGrantsDeleted = (await AccessGrant.deleteMany({ patientId })).deletedCount;

        // Retained (see docs/SECURITY.md, "Retention"): the treating doctor's
        // and hospital's clinical record. Kept against the now-anonymous
        // patient stub, without the patient's own free-text.
        summary.appointmentsRetained = (
            await Appointment.updateMany(
                { patientId },
                { $unset: { notes: 1, cancellationReason: 1 } }
            )
        ).matchedCount;
        summary.prescriptionsRetained = await Prescription.countDocuments({ patientId });

        const emergencies = await Emergency.find({ patientId })
            .select("patientLocation")
            .lean();

        for (const emergency of emergencies) {
            await Emergency.updateOne(
                { _id: emergency._id },
                {
                    $set: {
                        "patientLocation.coordinates": coarsen(
                            emergency.patientLocation?.coordinates
                        ),
                    },
                    $unset: { description: 1, cancellationReason: 1 },
                }
            );
        }
        summary.emergenciesRetained = emergencies.length;

        await Patient.updateOne(
            { _id: patientId },
            {
                $unset: {
                    dateOfBirth: 1,
                    gender: 1,
                    bloodGroup: 1,
                    height: 1,
                    weight: 1,
                    address: 1,
                    emergencyContact: 1,
                    allergies: 1,
                    medicalHistory: 1,
                },
                $set: {
                    aiConsent: { text: false, images: false, updatedAt: new Date() },
                },
            }
        );
        summary.profileAnonymised = true;
    }

    summary.notificationsDeleted = (await Notification.deleteMany({ userId })).deletedCount;

    // Sign out everywhere, then drop the session records (device, IP).
    summary.sessionsRevoked = await revokeAllSessions(userId, "ACCOUNT_ERASED");
    await Session.deleteMany({ userId });
    await PasswordReset.deleteMany({ userId });

    if (originalEmail) {
        await LoginThrottle.deleteOne({ key: sha256(`login:${originalEmail}`) });
    }

    await User.updateOne(
        { _id: userId },
        {
            $set: {
                name: "Deleted user",
                email: `deleted-${userId}@deleted.invalid`,
                password: await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10),
                isActive: false,
                deletedAt: user.deletedAt || new Date(),
            },
            $unset: { phone: 1 },
            $inc: { tokenVersion: 1 },
        }
    );
    summary.accountAnonymised = true;
    summary.accessLogRetained = await AccessLog.countDocuments(
        patient ? { patientId: patient._id } : { _id: null }
    );

    if (originalEmail) {
        sendEmail({
            to: originalEmail,
            tag: "erasure-completed",
            subject: "Your Arogya Mitra account has been deleted",
            text:
                `Hello ${originalName},\n\n` +
                "As you asked, your Arogya Mitra account and health data have been deleted. " +
                "Records that doctors and hospitals must keep by law (consultations and prescriptions) are retained without your name or contact details.\n",
        });
    }

    return summary;
};

// Runs erasures whose cooling-off has ended. Called by jobs/privacyErasure.
const processDueErasures = async (now = new Date()) => {
    // Requeue work orphaned by a crash mid-erasure.
    await PrivacyRequest.updateMany(
        {
            type: "ERASURE",
            status: "PROCESSING",
            updatedAt: { $lt: new Date(now.getTime() - 3600 * 1000) },
        },
        { $set: { status: "PENDING" } }
    );

    let processed = 0;

    for (;;) {
        const request = await PrivacyRequest.findOneAndUpdate(
            { type: "ERASURE", status: "PENDING", scheduledFor: { $lte: now } },
            { $set: { status: "PROCESSING" } },
            { sort: { scheduledFor: 1 }, returnDocument: "after" }
        );

        if (!request) {
            break;
        }

        try {
            const summary = await eraseAccount(request.userId);

            await PrivacyRequest.updateOne(
                { _id: request._id },
                {
                    $set: { status: "COMPLETED", completedAt: new Date(), summary },
                    $unset: { errorMessage: 1, reason: 1 },
                }
            );

            logger.info("account erased", {
                event: "privacy.erasure_completed",
                userId: String(request.userId),
                privacyRequestId: String(request._id),
            });
        } catch (error) {
            // Erasure is idempotent, so retry in an hour.
            await PrivacyRequest.updateOne(
                { _id: request._id },
                {
                    $set: {
                        status: "PENDING",
                        scheduledFor: new Date(
                            Math.max(now.getTime(), Date.now()) + 3600 * 1000
                        ),
                        errorMessage: String(error.message).slice(0, 500),
                    },
                }
            );

            logger.error("account erasure failed; will retry", {
                event: "privacy.erasure_failed",
                privacyRequestId: String(request._id),
                err: error,
            });
        }

        processed += 1;
    }

    return processed;
};

module.exports = {
    exportUserData,
    listRequests,
    requestErasure,
    cancelRequest,
    eraseAccount,
    processDueErasures,
};
