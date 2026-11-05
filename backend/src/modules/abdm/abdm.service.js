// ABHA linking for patients (ABDM milestone M1).
//
// Two ways to record an ABHA:
// 1. Verified: OTP through ABDM, then the patient checks the ABHA profile
//    against ours and confirms. Only this sets abha.verified = true.
// 2. Manual: the patient types their ABHA number/address. Stored with
//    verified = false and linkedVia = "MANUAL", shown as unverified, and
//    never used as an identifier in exports.
//
// Never log ABHA numbers, addresses, OTPs or ABDM tokens.
const mongoose = require("mongoose");

const Patient = require("../patients/patient.model");
const AbhaLinkSession = require("./abhaLinkSession.model");
const abdm = require("../../services/abdm");
const {
    normalizeAbhaNumber,
    normalizeAbhaAddress,
} = require("../../utils/abdmIdentifiers");

const SESSION_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 3;

const httpError = (message, statusCode, details) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    if (details) error.details = details;
    return error;
};

const requireConfigured = () => {
    const config = abdm.getAbdmConfig();

    if (!config.configured) {
        throw httpError("ABDM integration not configured", 503);
    }

    return config;
};

const getPatientOrThrow = async (userId) => {
    const patient = await Patient.findOne({ userId }).populate("userId", "name");

    if (!patient) {
        throw httpError("Patient profile not found", 404);
    }

    return patient;
};

const abhaView = (abha) => ({
    number: abha?.number || null,
    address: abha?.address || null,
    verified: Boolean(abha?.verified),
    verifiedAt: abha?.verifiedAt || null,
    linkedVia: abha?.linkedVia || null,
});

// ---------- Matching ----------

const HONORIFICS = new Set(["mr", "mrs", "ms", "miss", "dr", "smt", "shri", "sri", "kumari", "km"]);

const nameTokens = (name) =>
    String(name || "")
        .toLowerCase()
        .replace(/[^a-z\s]/g, " ")
        .split(/\s+/)
        .filter((token) => token && !HONORIFICS.has(token));

// Lenient on purpose: Indian names vary in order, middle names and
// initials across records. Every token of the shorter name must appear in
// the longer one; a single letter matches a token with that initial.
const namesMatch = (a, b) => {
    const left = nameTokens(a);
    const right = nameTokens(b);

    if (!left.length || !right.length) return null;

    const [short, long] = left.length <= right.length ? [left, right] : [right, left];

    return short.every((token) =>
        token.length === 1
            ? long.some((other) => other.startsWith(token))
            : long.includes(token)
    );
};

// Compares only the parts ABDM gave us (it may send just the year).
const dobMatches = (ours, theirs) => {
    if (!ours || !theirs?.year) return null;

    const date = new Date(ours);

    if (date.getUTCFullYear() !== theirs.year) return false;
    if (theirs.month && date.getUTCMonth() + 1 !== theirs.month) return false;
    if (theirs.day && date.getUTCDate() !== theirs.day) return false;

    return true;
};

const compareProfiles = (patient, profile) => ({
    name: namesMatch(patient.userId?.name, profile.name),
    dateOfBirth: dobMatches(patient.dateOfBirth, profile.dateOfBirth),
    gender: patient.gender && profile.gender ? patient.gender === profile.gender : null,
});

// ---------- Status and manual entry ----------

const getStatus = async (userId) => {
    const config = abdm.getAbdmConfig();
    const patient = await getPatientOrThrow(userId);

    return {
        configured: config.configured,
        environment: config.configured ? config.environment : null,
        abha: abhaView(patient.abha),
    };
};

const validateManual = ({ number, address } = {}) => {
    const errors = {};
    const result = {};

    if (number) {
        result.number = normalizeAbhaNumber(number);
        if (!result.number) errors.number = "ABHA number must be 14 digits, e.g. 91-1234-5678-9012";
    }

    if (address) {
        result.address = normalizeAbhaAddress(address);
        if (!result.address) errors.address = "ABHA address must look like name@abdm";
    }

    if (!number && !address) {
        errors.number = "Enter your ABHA number or ABHA address";
    }

    if (Object.keys(errors).length) {
        throw httpError("Validation failed", 400, errors);
    }

    return result;
};

const saveManualAbha = async (userId, input) => {
    const { number, address } = validateManual(input);
    const patient = await getPatientOrThrow(userId);

    if (patient.abha?.verified) {
        throw httpError(
            "Your ABHA is already verified. Unlink it first if you want to enter a different one.",
            409
        );
    }

    patient.abha = {
        number: number || undefined,
        address: address || undefined,
        verified: false,
        verifiedAt: null,
        linkedVia: "MANUAL",
    };
    await patient.save();

    return abhaView(patient.abha);
};

const unlinkAbha = async (userId) => {
    const patient = await getPatientOrThrow(userId);

    patient.abha = { verified: false, verifiedAt: null };
    await patient.save();
    await AbhaLinkSession.deleteMany({ patientId: patient._id });

    return abhaView(patient.abha);
};

// ---------- OTP linking ----------

const LOGIN_HINTS = ["abha-number", "abha-address"];
const OTP_SYSTEMS = ["aadhaar", "abdm"];

const validateOtpStart = ({ loginHint, otpSystem, value } = {}) => {
    const errors = {};

    if (!LOGIN_HINTS.includes(loginHint)) errors.loginHint = "Choose ABHA number or ABHA address";
    if (!OTP_SYSTEMS.includes(otpSystem)) errors.otpSystem = "Choose Aadhaar OTP or mobile OTP";

    let normalized = null;

    if (loginHint === "abha-number") {
        normalized = normalizeAbhaNumber(value);
        if (!normalized) errors.value = "ABHA number must be 14 digits, e.g. 91-1234-5678-9012";
    } else if (loginHint === "abha-address") {
        normalized = normalizeAbhaAddress(value);
        if (!normalized) errors.value = "ABHA address must look like name@abdm";
    }

    if (Object.keys(errors).length) {
        throw httpError("Validation failed", 400, errors);
    }

    return normalized;
};

const startOtpLink = async (userId, input) => {
    const config = requireConfigured();
    const value = validateOtpStart(input);

    if (input.loginHint === "abha-address" && !value.endsWith(config.abhaAddressSuffix)) {
        throw httpError("Validation failed", 400, {
            value: `In this environment ABHA addresses end with ${config.abhaAddressSuffix}`,
        });
    }

    const patient = await getPatientOrThrow(userId);
    const { txnId, message, scope } = await abdm.requestLoginOtp({
        loginHint: input.loginHint,
        otpSystem: input.otpSystem,
        value,
    });

    // One pending attempt per patient.
    await AbhaLinkSession.deleteMany({ patientId: patient._id, status: { $ne: "LINKED" } });

    const session = await AbhaLinkSession.create({
        patientId: patient._id,
        loginHint: input.loginHint,
        otpSystem: input.otpSystem,
        scope,
        requested: value,
        txnId,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });

    return {
        sessionId: session._id,
        message: message || "OTP sent",
        expiresAt: session.expiresAt,
    };
};

const findSession = async (patient, sessionId, status) => {
    if (!mongoose.Types.ObjectId.isValid(sessionId)) {
        throw httpError("Validation failed", 400, { sessionId: "A valid sessionId is required" });
    }

    const session = await AbhaLinkSession.findOne({
        _id: sessionId,
        patientId: patient._id,
    }).select("+txnId +requested");

    if (!session || session.expiresAt <= new Date()) {
        throw httpError("This linking attempt has expired. Please request a new OTP.", 410);
    }

    if (session.status !== status) {
        throw httpError("This linking attempt is not at that step. Please start again.", 409);
    }

    return session;
};

const verifyOtpLink = async (userId, { sessionId, otp } = {}) => {
    requireConfigured();

    if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
        throw httpError("Validation failed", 400, { otp: "Enter the 6-digit OTP" });
    }

    const patient = await getPatientOrThrow(userId);
    const session = await findSession(patient, sessionId, "OTP_SENT");

    if (session.attempts >= MAX_OTP_ATTEMPTS) {
        session.status = "FAILED";
        await session.save();
        throw httpError("Too many wrong OTPs. Please request a new OTP.", 429);
    }

    session.attempts += 1;
    await session.save();

    const { token } = await abdm.verifyLoginOtp({
        loginHint: session.loginHint,
        scope: session.scope,
        txnId: session.txnId,
        otp,
    });

    // The ABDM user token is used once here and never stored.
    const profile = await abdm.fetchProfile({ loginHint: session.loginHint, token });
    const number = normalizeAbhaNumber(profile.abhaNumber || "");
    const address = normalizeAbhaAddress(profile.abhaAddress || "") || profile.abhaAddress || null;

    // Guard against ABDM answering for a different account than requested.
    const sameAccount =
        session.loginHint === "abha-number"
            ? number === session.requested
            : String(address || "").toLowerCase() === session.requested;

    if (!number || !sameAccount) {
        session.status = "FAILED";
        await session.save();
        throw httpError("ABDM returned a different ABHA than the one you entered. Please try again.", 409);
    }

    const match = compareProfiles(patient, profile);

    session.status = "VERIFIED";
    session.abhaProfile = {
        abhaNumber: number,
        abhaAddress: address,
        name: profile.name,
        gender: profile.gender,
        dateOfBirthText: profile.dateOfBirthText,
    };
    session.match = match;
    await session.save();

    return confirmationView(session);
};

// What the patient sees before confirming, and whether linking is allowed.
// A date-of-birth or gender mismatch blocks linking: it most likely means
// someone else's ABHA, or a profile that needs correcting first. A name
// mismatch only needs the patient's explicit acknowledgement, because
// spellings differ between records.
const confirmationView = (session) => {
    const { match } = session;
    const blocking = [];

    if (match.dateOfBirth === false) blocking.push("dateOfBirth");
    if (match.gender === false) blocking.push("gender");

    return {
        sessionId: session._id,
        abhaProfile: session.abhaProfile,
        match,
        canLink: blocking.length === 0,
        blockingMismatches: blocking,
        nameNeedsConfirmation: match.name === false,
    };
};

const confirmOtpLink = async (userId, { sessionId, confirm, acceptNameMismatch } = {}) => {
    requireConfigured();

    if (confirm !== true) {
        throw httpError("Validation failed", 400, { confirm: "Confirm that this ABHA is yours" });
    }

    const patient = await getPatientOrThrow(userId);
    const session = await findSession(patient, sessionId, "VERIFIED");
    const view = confirmationView(session);

    if (!view.canLink) {
        throw httpError(
            "The date of birth or gender on this ABHA doesn't match your profile. Correct your profile, or check that this is your ABHA.",
            409,
            { mismatches: view.blockingMismatches }
        );
    }

    if (view.nameNeedsConfirmation && acceptNameMismatch !== true) {
        throw httpError(
            "The name on this ABHA is different from your profile. Confirm that it is yours to continue.",
            409,
            { mismatches: ["name"] }
        );
    }

    const { abhaNumber, abhaAddress } = session.abhaProfile;
    const takenBy = await Patient.exists({
        _id: { $ne: patient._id },
        "abha.number": abhaNumber,
        "abha.verified": true,
    });

    if (takenBy) {
        throw httpError("This ABHA is already linked to another Arogya Mitra account.", 409);
    }

    patient.abha = {
        number: abhaNumber,
        address: abhaAddress || undefined,
        verified: true,
        verifiedAt: new Date(),
        linkedVia: session.otpSystem === "aadhaar" ? "ABDM_OTP_AADHAAR" : "ABDM_OTP_MOBILE",
    };

    try {
        await patient.save();
    } catch (error) {
        if (error.code === 11000) {
            throw httpError("This ABHA is already linked to another Arogya Mitra account.", 409);
        }
        throw error;
    }

    session.status = "LINKED";
    await session.save();

    return abhaView(patient.abha);
};

module.exports = {
    namesMatch,
    dobMatches,
    getStatus,
    saveManualAbha,
    unlinkAbha,
    startOtpLink,
    verifyOtpLink,
    confirmOtpLink,
};
