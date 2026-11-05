// The privacy notice users accept at registration. Bump the version whenever
// the notice text (frontend/src/pages/legal/PrivacyNoticePage.jsx) changes
// materially, and keep both in sync.
const PRIVACY_NOTICE_VERSION = "2026-11-05";

// DPDP erasure requests wait this long before running, so a mistaken or
// coerced request can be cancelled.
const erasureCoolingOffDays = () =>
    Number(process.env.ERASURE_COOLING_OFF_DAYS) || 7;

// Registration must carry acceptPrivacyNotice: true. Enforced in production
// by default; older API clients and the test suite may omit it elsewhere.
const requireNoticeAcceptance = () =>
    process.env.REQUIRE_NOTICE_ACCEPTANCE
        ? process.env.REQUIRE_NOTICE_ACCEPTANCE === "true"
        : process.env.NODE_ENV === "production";

module.exports = {
    PRIVACY_NOTICE_VERSION,
    erasureCoolingOffDays,
    requireNoticeAcceptance,
};
