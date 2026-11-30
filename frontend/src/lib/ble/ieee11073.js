// IEEE 11073-20601 number formats used by the Bluetooth SIG health
// profiles (Personal Health Devices Transcoding white paper, section 2.2).
// Pure functions over a DataView, no browser APIs, so they run under
// `node --test`.
//
// SFLOAT (16 bit): 4-bit signed exponent (high nibble), 12-bit signed
//                  mantissa; value = mantissa * 10^exponent.
// FLOAT  (32 bit): 8-bit signed exponent (high byte), 24-bit signed
//                  mantissa.
// Reserved mantissas (NaN, NRes, +/-INFINITY, reserved) mean "no valid
// value" and are returned as null.

const SFLOAT_SPECIAL = new Set([0x07ff, 0x0800, 0x07fe, 0x0802, 0x0801]);
const FLOAT_SPECIAL = new Set([0x7fffff, 0x800000, 0x7ffffe, 0x800002, 0x800001]);

// Rounds away binary noise from 10^exponent (e.g. 0.1 * 3).
const scale = (mantissa, exponent) => {
    const value = mantissa * 10 ** exponent;
    const decimals = Math.max(0, -exponent);
    return Number(value.toFixed(Math.min(decimals, 10)));
};

export const readSfloat = (view, offset) => {
    const raw = view.getUint16(offset, true);
    const rawMantissa = raw & 0x0fff;

    if (SFLOAT_SPECIAL.has(rawMantissa)) return null;

    const mantissa = rawMantissa >= 0x0800 ? rawMantissa - 0x1000 : rawMantissa;
    let exponent = raw >> 12;
    if (exponent >= 0x8) exponent -= 0x10;

    return scale(mantissa, exponent);
};

export const readFloat = (view, offset) => {
    const raw = view.getUint32(offset, true);
    const rawMantissa = raw & 0x00ffffff;

    if (FLOAT_SPECIAL.has(rawMantissa)) return null;

    const mantissa = rawMantissa >= 0x800000 ? rawMantissa - 0x1000000 : rawMantissa;
    const exponent = view.getInt8(offset + 3);

    return scale(mantissa, exponent);
};

// Date Time characteristic layout (0x2A08), 7 bytes: year (uint16, 0 =
// unknown), month (1-12, 0 = unknown), day (1-31, 0 = unknown), hours,
// minutes, seconds. Devices keep local wall-clock time with no zone, so
// it is read in the browser's zone. Returns null when unknown or invalid.
export const readDateTime = (view, offset) => {
    const year = view.getUint16(offset, true);
    const month = view.getUint8(offset + 2);
    const day = view.getUint8(offset + 3);
    const hours = view.getUint8(offset + 4);
    const minutes = view.getUint8(offset + 5);
    const seconds = view.getUint8(offset + 6);

    if (year < 1582 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    if (hours > 23 || minutes > 59 || seconds > 59) return null;

    const date = new Date(year, month - 1, day, hours, minutes, seconds);

    // Rejects 31 February and the like.
    return date.getDate() === day ? date : null;
};

// Accepts an ArrayBuffer, a typed array, a DataView or a plain byte list.
export const toDataView = (value) => {
    if (value instanceof DataView) return value;
    if (value instanceof ArrayBuffer) return new DataView(value);
    if (ArrayBuffer.isView(value)) return new DataView(value.buffer, value.byteOffset, value.byteLength);
    if (Array.isArray(value)) return new DataView(Uint8Array.from(value).buffer);
    throw new TypeError("Expected bytes");
};
