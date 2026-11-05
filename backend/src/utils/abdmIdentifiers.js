// Format checks for ABDM identifiers. These check shape only; they cannot
// prove an identifier exists or belongs to the person entering it. Only the
// ABDM OTP flow (services/abdm) does that.
//
// Sources (checked Nov 2026):
// - ABHA number: 14 digits, shown as XX-XXXX-XXXX-XXXX. NRCeS FHIR IG
//   examples use this form (e.g. Patient identifier "22-7225-4829-5255").
// - ABHA address: "<handle>@abdm" in production, "<handle>@sbx" in the
//   sandbox. ABDM's exact handle rules (length, allowed punctuation) are not
//   published in one place we could verify, so the rule below is lenient:
//   3-32 letters/digits, with single "." or "_" between them.
// - HPR id (Healthcare Professionals Registry): 14 digits, XX-XXXX-XXXX-XXXX
//   (NRCeS Practitioner example "21-1521-3828-3227").
// - HFR id (Health Facility Registry): "IN" followed by 10 digits, e.g.
//   IN2910000123. [UNVERIFIED against an official HFR spec; adjust here if
//   HFR issues another shape.]

const ABHA_ADDRESS_PATTERN = /^(?=[a-z0-9._]{3,32}@)[a-z0-9]+(?:[._][a-z0-9]+)*@(abdm|sbx)$/;
const HFR_PATTERN = /^IN\d{10}$/;

const digitsOnly = (value) => String(value).replace(/[\s-]/g, "");

// Returns the 14-digit number as XX-XXXX-XXXX-XXXX, or null.
const formatFourteenDigit = (value) => {
    if (typeof value !== "string" && typeof value !== "number") return null;

    const digits = digitsOnly(value);

    if (!/^\d{14}$/.test(digits)) return null;

    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6, 10)}-${digits.slice(10)}`;
};

const normalizeAbhaNumber = formatFourteenDigit;

const normalizeAbhaAddress = (value) => {
    if (typeof value !== "string") return null;

    const address = value.trim().toLowerCase();

    return ABHA_ADDRESS_PATTERN.test(address) ? address : null;
};

const normalizeHprId = formatFourteenDigit;

const normalizeHfrId = (value) => {
    if (typeof value !== "string") return null;

    const id = value.trim().toUpperCase();

    return HFR_PATTERN.test(id) ? id : null;
};

// Shows only the last four digits, e.g. "XX-XXXX-XXXX-1234".
const maskAbhaNumber = (number) =>
    number ? `XX-XXXX-XXXX-${String(number).slice(-4)}` : null;

module.exports = {
    normalizeAbhaNumber,
    normalizeAbhaAddress,
    normalizeHprId,
    normalizeHfrId,
    maskAbhaNumber,
};
