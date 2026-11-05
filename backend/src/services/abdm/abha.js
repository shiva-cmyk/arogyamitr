// ABHA verification by OTP (ABDM milestone M1, ABHA v3 APIs).
//
// The patient proves they hold an ABHA by entering an OTP that ABDM sends
// to their Aadhaar-linked mobile (otpSystem "aadhaar") or their
// ABHA-registered mobile (otpSystem "abdm"). We then read their ABHA profile
// to compare with ours.
//
// Request shapes follow the ABHA v3 login APIs as documented by ABDM's
// developer forum and community guides (Nov 2026). Paths and scope names
// must be re-checked against the official v3 Swagger in the sandbox before
// certification; they are all in FLOWS below.
//   request OTP: { scope: [<login scope>, "aadhaar-verify" | "mobile-verify"],
//                  loginHint: "abha-number" | "abha-address",
//                  loginId: <encrypted>, otpSystem: "aadhaar" | "abdm" }
//   verify OTP:  { scope, authData: { authMethods: ["otp"],
//                  otp: { txnId, otpValue: <encrypted> } } }
//   profile:     GET with header X-token: Bearer <token from verify>
const { AbdmError, callAbha, encrypt } = require("./gatewayClient");

const FLOWS = {
    "abha-number": {
        loginScope: "abha-login",
        requestPath: "/abha/api/v3/profile/login/request/otp",
        verifyPath: "/abha/api/v3/profile/login/verify",
        profilePath: "/abha/api/v3/profile/account",
    },
    "abha-address": {
        loginScope: "abha-address-login",
        requestPath: "/abha/api/v3/phr/web/login/abha/request/otp",
        verifyPath: "/abha/api/v3/phr/web/login/abha/verify",
        profilePath: "/abha/api/v3/phr/web/login/profile/abha-profile",
    },
};

const OTP_SCOPES = { aadhaar: "aadhaar-verify", abdm: "mobile-verify" };

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

// Turns ABDM failures into messages for patients. 4xx from ABDM usually
// means the input was wrong; anything else is ABDM being unavailable.
const translate = (error, clientMessage) => {
    if (!(error instanceof AbdmError)) throw error;

    if (!error.gatewayFault && error.upstreamStatus >= 400 && error.upstreamStatus < 500) {
        throw httpError(clientMessage, 400);
    }

    // Logged without request data: status and ABDM error code only.
    console.error("ABDM call failed:", error.message, error.upstreamStatus || "", error.code || "");
    throw httpError("ABDM is not responding right now. Please try again later.", 502);
};

const scopeFor = (loginHint, otpSystem) => [FLOWS[loginHint].loginScope, OTP_SCOPES[otpSystem]];

// value: an ABHA number (XX-XXXX-XXXX-XXXX) or ABHA address, already
// validated by the caller.
const requestLoginOtp = async ({ loginHint, otpSystem, value }) => {
    const flow = FLOWS[loginHint];
    const scope = scopeFor(loginHint, otpSystem);

    try {
        const body = await callAbha(flow.requestPath, {
            body: { scope, loginHint, loginId: await encrypt(value), otpSystem },
        });

        if (!body?.txnId) {
            throw new AbdmError("No transaction id", { upstreamStatus: 502 });
        }

        // ABDM's message names the masked mobile, e.g. "OTP sent to ******1234".
        return { txnId: body.txnId, message: typeof body.message === "string" ? body.message : null, scope };
    } catch (error) {
        return translate(error, "ABDM could not send an OTP for this ABHA. Check the number or address.");
    }
};

const verifyLoginOtp = async ({ loginHint, scope, txnId, otp }) => {
    const flow = FLOWS[loginHint];
    let body;

    try {
        body = await callAbha(flow.verifyPath, {
            body: {
                scope,
                authData: { authMethods: ["otp"], otp: { txnId, otpValue: await encrypt(otp) } },
            },
        });
    } catch (error) {
        return translate(error, "The OTP is incorrect or has expired.");
    }

    const token = body?.token || body?.tokens?.token;

    if (!token || (body.authResult && String(body.authResult).toLowerCase() !== "success")) {
        throw httpError("The OTP is incorrect or has expired.", 400);
    }

    return { token };
};

const GENDERS = { M: "MALE", F: "FEMALE", O: "OTHER", T: "OTHER" };

const pad = (n) => String(n).padStart(2, "0");

// ABDM returns DOB either as dateOfBirth ("dd-mm-yyyy" or "yyyy-mm-dd") or
// as dayOfBirth/monthOfBirth/yearOfBirth; day and month may be missing.
const parseDob = (profile) => {
    const text = profile.dateOfBirth || profile.dob;
    let match = typeof text === "string" && text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);

    if (match) return { year: Number(match[3]), month: Number(match[2]), day: Number(match[1]) };

    match = typeof text === "string" && text.match(/^(\d{4})-(\d{2})-(\d{2})/);

    if (match) return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };

    const year = Number(profile.yearOfBirth);

    if (!year) return null;

    return {
        year,
        month: Number(profile.monthOfBirth) || undefined,
        day: Number(profile.dayOfBirth) || undefined,
    };
};

const normalizeProfile = (body = {}) => {
    const profile = body.profile || body;
    const name =
        profile.name ||
        profile.fullName ||
        [profile.firstName, profile.middleName, profile.lastName].filter(Boolean).join(" ");
    const dob = parseDob(profile);

    return {
        abhaNumber: profile.ABHANumber || profile.abhaNumber || profile.healthIdNumber || null,
        abhaAddress:
            profile.preferredAbhaAddress ||
            profile.abhaAddress ||
            profile.healthId ||
            (Array.isArray(profile.phrAddress) ? profile.phrAddress[0] : null) ||
            null,
        name: name || null,
        gender: GENDERS[String(profile.gender || "").toUpperCase()] || null,
        dateOfBirth: dob,
        dateOfBirthText: dob
            ? [dob.year, dob.month && pad(dob.month), dob.day && pad(dob.day)].filter(Boolean).join("-")
            : null,
    };
};

const fetchProfile = async ({ loginHint, token }) => {
    try {
        const body = await callAbha(FLOWS[loginHint].profilePath, {
            method: "GET",
            headers: { "X-token": `Bearer ${token}` },
        });

        return normalizeProfile(body);
    } catch (error) {
        return translate(error, "ABDM did not return the ABHA profile. Please try again.");
    }
};

module.exports = {
    FLOWS,
    OTP_SCOPES,
    requestLoginOtp,
    verifyLoginOtp,
    fetchProfile,
    normalizeProfile,
};
