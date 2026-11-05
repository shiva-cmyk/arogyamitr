const crypto = require("crypto");

// Stable, opaque resource ids. The same source record always gets the same
// UUID, so re-exports update rather than duplicate on the receiving side,
// but the UUID cannot be reversed into our database id.
//
// The key is HMAC'd with FHIR_ID_SECRET. Changing that secret changes every
// exported id, so set it once per deployment and keep it.
const DEFAULT_SECRET = "arogya-mitra-fhir-ids-v1";

const secret = () => process.env.FHIR_ID_SECRET || DEFAULT_SECRET;

// Formats 16 bytes of an HMAC as an RFC 4122 version-8 ("custom") UUID.
const stableUuid = (...parts) => {
    const bytes = crypto
        .createHmac("sha256", secret())
        .update(parts.map(String).join("|"))
        .digest()
        .subarray(0, 16);

    bytes[6] = (bytes[6] & 0x0f) | 0x80; // version 8
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant

    const hex = bytes.toString("hex");

    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const urn = (id) => `urn:uuid:${id}`;

module.exports = {
    stableUuid,
    urn,
};
