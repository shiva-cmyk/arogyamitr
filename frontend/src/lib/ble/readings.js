// Turns parsed GATT measurements into readings for POST /api/vitals/batch
// (backend/src/modules/vitals/vital.service.js normalizeReading): canonical
// units, a source label, the device's own time stamp when it is plausible,
// and a stable externalId so a re-sent reading is never stored twice.
// Pure apart from crypto.subtle (available in browsers and Node 20).
import { CHARACTERISTICS, DEVICE_PROFILES } from "./profiles.js";

export const SOURCE_APP = "WEB_BLUETOOTH";

const FUTURE_TOLERANCE_MS = 5 * 60000;
const MAX_AGE_MS = 730 * 86400000;

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

// A device clock that was never set (or reset by a battery change) reports
// dates in the past or future. Returns the device time when plausible.
export const plausibleTime = (timestamp, now) => {
    if (!(timestamp instanceof Date) || Number.isNaN(timestamp.getTime())) return null;
    const t = timestamp.getTime();
    if (t > now.getTime() + FUTURE_TOLERANCE_MS) return null;
    if (t < now.getTime() - MAX_AGE_MS) return null;
    return timestamp;
};

const source = (deviceType, deviceName) => ({
    kind: DEVICE_PROFILES[deviceType].kind,
    app: SOURCE_APP,
    ...(deviceName ? { device: String(deviceName).slice(0, 120) } : {}),
});

// Returns [] when the measurement holds nothing worth storing.
//   deviceType: key of DEVICE_PROFILES
//   characteristic: the characteristic UUID (number) it came from
//   parsed: the parser's output
export const readingsFrom = (deviceType, characteristic, parsed, { deviceName, now = new Date() } = {}) => {
    const src = source(deviceType, deviceName);
    const at = (timestamp) => (plausibleTime(timestamp, now) || now).toISOString();

    switch (characteristic) {
        case CHARACTERISTICS.HEART_RATE_MEASUREMENT: {
            // 0 bpm, or a strap reporting it is not touching skin.
            if (!isNumber(parsed.heartRate) || parsed.heartRate === 0 || parsed.contactDetected === false) return [];
            return [{ type: "HEART_RATE", value: parsed.heartRate, measuredAt: now.toISOString(), source: src }];
        }

        case CHARACTERISTICS.BLOOD_PRESSURE_MEASUREMENT: {
            if (!isNumber(parsed.systolic) || !isNumber(parsed.diastolic)) return [];
            const measuredAt = at(parsed.timestamp);
            const readings = [
                {
                    type: "BLOOD_PRESSURE",
                    systolic: Math.round(parsed.systolic),
                    diastolic: Math.round(parsed.diastolic),
                    measuredAt,
                    source: src,
                },
            ];
            if (isNumber(parsed.pulseRate) && parsed.pulseRate > 0) {
                readings.push({ type: "HEART_RATE", value: Math.round(parsed.pulseRate), measuredAt, source: src });
            }
            return readings;
        }

        case CHARACTERISTICS.PLX_SPOT_CHECK:
        case CHARACTERISTICS.PLX_CONTINUOUS: {
            if (!parsed.usable || !isNumber(parsed.spo2) || parsed.spo2 <= 0) return [];
            const measuredAt = characteristic === CHARACTERISTICS.PLX_SPOT_CHECK ? at(parsed.timestamp) : now.toISOString();
            const readings = [{ type: "SPO2", value: Math.round(parsed.spo2), measuredAt, source: src }];
            if (isNumber(parsed.pulseRate) && parsed.pulseRate > 0) {
                readings.push({ type: "HEART_RATE", value: Math.round(parsed.pulseRate), measuredAt, source: src });
            }
            return readings;
        }

        case CHARACTERISTICS.TEMPERATURE_MEASUREMENT: {
            if (!isNumber(parsed.celsius)) return [];
            return [{ type: "TEMPERATURE", value: Number(parsed.celsius.toFixed(1)), measuredAt: at(parsed.timestamp), source: src }];
        }

        case CHARACTERISTICS.WEIGHT_MEASUREMENT: {
            if (parsed.unsuccessful || !isNumber(parsed.kg)) return [];
            return [{ type: "WEIGHT", value: Number(parsed.kg.toFixed(1)), measuredAt: at(parsed.timestamp), source: src }];
        }

        case CHARACTERISTICS.GLUCOSE_MEASUREMENT: {
            if (!parsed.usable) return [];
            // Stored records: without a believable time we cannot say when
            // the blood was tested, so the record is skipped.
            const time = plausibleTime(parsed.timestamp, now);
            if (!time) return [];
            return [
                {
                    type: "BLOOD_GLUCOSE",
                    value: parsed.mgDl,
                    measuredAt: time.toISOString(),
                    source: src,
                    sequenceNumber: parsed.sequenceNumber,
                },
            ];
        }

        default:
            return [];
    }
};

// ---------- Thinning continuous streams ----------

// How far a value is from "unremarkable": the sample kept for each minute
// is the most extreme one, so short spikes and drops are not averaged away
// (the mobile app uses the same rule for heart rate).
const EXTREMENESS = {
    HEART_RATE: (value) => Math.abs(value - 70),
    SPO2: (value) => 100 - value,
};

const minuteOf = (reading) => Math.floor(new Date(reading.measuredAt).getTime() / 60000);

export const thinPerMinute = (readings) => {
    const buckets = new Map();

    for (const reading of readings) {
        const score = EXTREMENESS[reading.type];
        const key = `${reading.type}:${minuteOf(reading)}`;
        const current = buckets.get(key);

        if (!current || (score && score(reading.value) > score(current.value))) {
            buckets.set(key, reading);
        }
    }

    return [...buckets.values()].sort(
        (a, b) => new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime()
    );
};

// Collects streamed readings and hands out one per type per minute once
// the minute is over.
export class MinuteBuffer {
    constructor() {
        this.pending = [];
    }

    add(readings) {
        this.pending.push(...readings);
    }

    get size() {
        return this.pending.length;
    }

    // Readings from minutes that have ended, thinned.
    takeCompleted(now = new Date()) {
        const currentMinute = Math.floor(now.getTime() / 60000);
        const done = this.pending.filter((r) => minuteOf(r) < currentMinute);
        this.pending = this.pending.filter((r) => minuteOf(r) >= currentMinute);
        return thinPerMinute(done);
    }

    takeAll() {
        const all = this.pending;
        this.pending = [];
        return thinPerMinute(all);
    }
}

// ---------- Stable ids ----------

const toHex = (buffer) =>
    [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

// sha256(device id | type | time | values [| sequence number]). The device
// id from Web Bluetooth is a per-site random id, so nothing about the
// device leaves the browser in clear.
export const externalIdFor = async (reading, deviceId) => {
    const parts = [
        deviceId || "unknown",
        reading.type,
        reading.measuredAt,
        reading.type === "BLOOD_PRESSURE" ? `${reading.systolic}/${reading.diastolic}` : String(reading.value),
        reading.sequenceNumber ?? "",
    ];
    const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.join("|")));
    return `ble:${toHex(digest).slice(0, 48)}`;
};

// Adds externalId and drops helper fields the API does not accept.
export const toUploadReadings = async (readings, deviceId) =>
    Promise.all(
        readings.map(async (reading) => {
            const upload = { ...reading, externalId: await externalIdFor(reading, deviceId) };
            delete upload.sequenceNumber;
            return upload;
        })
    );
