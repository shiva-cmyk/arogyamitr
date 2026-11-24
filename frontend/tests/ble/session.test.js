import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { toDataView } from "../../src/lib/ble/ieee11073.js";
import { BleSession } from "../../src/lib/ble/session.js";
import { bluetoothStatus } from "../../src/lib/ble/support.js";
import { BP, GLUCOSE, HR, RACP_FIXTURES } from "./fixtures.js";

// A minimal Web Bluetooth stand-in: one device with one primary service
// (plus battery), whose characteristics can be made to "notify" bytes.
class FakeCharacteristic extends EventTarget {
    constructor(uuid, { value, onWrite } = {}) {
        super();
        this.uuid = uuid;
        this.value = value ? toDataView(value) : null;
        this.onWrite = onWrite;
        this.notifying = false;
        this.written = [];
    }
    async startNotifications() {
        this.notifying = true;
        return this;
    }
    async readValue() {
        return this.value;
    }
    async writeValueWithResponse(bytes) {
        this.written.push([...bytes]);
        queueMicrotask(() => this.onWrite?.(bytes));
    }
    emit(bytes) {
        this.value = toDataView(bytes);
        this.dispatchEvent(new Event("characteristicvaluechanged"));
    }
}

const fakeBluetooth = ({ service, characteristics, name = "Test device", battery = 85 }) => {
    const byUuid = new Map(characteristics.map((c) => [c.uuid, c]));
    const batteryChar = new FakeCharacteristic(0x2a19, { value: [battery] });
    const device = new EventTarget();
    device.id = "fake-device-id";
    device.name = name;
    device.gatt = {
        connected: false,
        async connect() {
            this.connected = true;
            return {
                getPrimaryService: async (uuid) => {
                    if (uuid === service) {
                        return {
                            getCharacteristic: async (c) => {
                                if (!byUuid.has(c)) throw Object.assign(new Error("not found"), { name: "NotFoundError" });
                                return byUuid.get(c);
                            },
                        };
                    }
                    if (uuid === 0x180f) return { getCharacteristic: async () => batteryChar };
                    throw new Error("no service");
                },
            };
        },
        disconnect() {
            this.connected = false;
            device.dispatchEvent(new Event("gattserverdisconnected"));
        },
    };
    return {
        device,
        requests: [],
        async requestDevice(options) {
            this.requests.push(options);
            return device;
        },
    };
};

const recorder = () => {
    const events = [];
    const uploads = [];
    return {
        events,
        uploads,
        onEvent: (event) => events.push(event),
        upload: async (readings) => {
            uploads.push(readings);
            return { accepted: readings.length, duplicates: 0, rejected: [], alerts: [] };
        },
    };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

// Waits until check() is true (hashing in crypto.subtle is asynchronous).
const waitFor = async (check, ms = 2000) => {
    const end = Date.now() + ms;
    while (!check()) {
        if (Date.now() > end) throw new Error("timed out waiting");
        await settle();
    }
};

describe("BleSession", () => {
    it("connects a BP monitor, reads battery and uploads each measurement at once", async () => {
        const measurement = new FakeCharacteristic(0x2a35);
        const bluetooth = fakeBluetooth({ service: 0x1810, characteristics: [measurement], name: "Omron X7" });
        const rec = recorder();
        const session = new BleSession({ deviceType: "BLOOD_PRESSURE", bluetooth, upload: rec.upload, onEvent: rec.onEvent });

        assert.equal(await session.request(), true);
        assert.deepEqual(bluetooth.requests[0].filters, [{ services: [0x1810] }]);
        assert.equal(session.state, "connected");
        assert.equal(measurement.notifying, true);
        assert.ok(rec.events.some((e) => e.type === "battery" && e.level === 85));

        measurement.emit(BP.withTimeAndPulse);
        await settle();

        assert.equal(rec.uploads.length, 1);
        const [bp, pulse] = rec.uploads[0];
        assert.equal(bp.systolic, 148);
        assert.equal(pulse.value, 80);
        assert.equal(bp.source.device, "Omron X7");
        assert.match(bp.externalId, /^ble:/);
        assert.ok(rec.events.some((e) => e.type === "uploaded" && e.count === 2));

        await session.dispose();
        assert.equal(session.state, "disconnected");
    });

    it("thins a heart-rate stream to one reading per minute and flushes on disconnect", async () => {
        const measurement = new FakeCharacteristic(0x2a37);
        const bluetooth = fakeBluetooth({ service: 0x180d, characteristics: [measurement], name: "Polar H10" });
        const rec = recorder();
        let now = new Date(Date.UTC(2026, 10, 25, 4, 0, 5));
        const session = new BleSession({ deviceType: "HEART_RATE", bluetooth, upload: rec.upload, onEvent: rec.onEvent, clock: () => now });

        await session.request();
        measurement.emit([0x00, 72]);
        now = new Date(Date.UTC(2026, 10, 25, 4, 0, 30));
        measurement.emit([0x00, 130]);
        now = new Date(Date.UTC(2026, 10, 25, 4, 1, 2));
        measurement.emit(HR.contactWithRr);
        await settle();
        assert.equal(rec.uploads.length, 0, "streams are not uploaded per beat");

        await session.flushStream();
        assert.deepEqual(rec.uploads[0].map((r) => r.value), [130]);
        assert.equal(rec.uploads[0][0].source.kind, "WEARABLE");

        bluetooth.device.gatt.disconnect();
        await settle();
        assert.deepEqual(rec.uploads[1].map((r) => r.value), [80]);
        assert.equal(session.state, "disconnected");

        // Reconnect re-subscribes.
        assert.equal(await session.connect(), true);
        assert.equal(session.state, "connected");
        await session.dispose();
    });

    it("asks a glucose meter for all stored records and uploads them together", async () => {
        const measurement = new FakeCharacteristic(0x2a18);
        const racp = new FakeCharacteristic(0x2a52, {
            onWrite: () => {
                measurement.emit(GLUCOSE.kgPerL);
                measurement.emit(GLUCOSE.molPerL);
                measurement.emit(GLUCOSE.controlSolution);
                racp.emit(RACP_FIXTURES.success);
            },
        });
        const bluetooth = fakeBluetooth({ service: 0x1808, characteristics: [measurement, racp] });
        const rec = recorder();
        const now = new Date(2026, 10, 25, 10, 0, 0);
        const session = new BleSession({ deviceType: "GLUCOSE", bluetooth, upload: rec.upload, onEvent: rec.onEvent, clock: () => now });

        await session.request();
        await waitFor(() => rec.uploads.length > 0);

        assert.deepEqual(racp.written, [[0x01, 0x01]]);
        assert.equal(rec.uploads.length, 1);
        assert.deepEqual(rec.uploads[0].map((r) => [r.type, r.value]), [["BLOOD_GLUCOSE", 110], ["BLOOD_GLUCOSE", 110]]);
        assert.notEqual(rec.uploads[0][0].externalId, rec.uploads[0][1].externalId);
        assert.ok(rec.events.some((e) => e.type === "racp" && e.result === "SUCCESS"));
        await session.dispose();
    });

    it("returns to idle when the chooser is cancelled", async () => {
        const rec = recorder();
        const bluetooth = {
            requestDevice: async () => {
                throw Object.assign(new Error("User cancelled"), { name: "NotFoundError" });
            },
        };
        const session = new BleSession({ deviceType: "SCALE", bluetooth, upload: rec.upload, onEvent: rec.onEvent });
        assert.equal(await session.request(), false);
        assert.equal(session.state, "idle");
    });

    it("reports an error when the device lacks the measurement", async () => {
        const bluetooth = fakeBluetooth({ service: 0x1809, characteristics: [] });
        const rec = recorder();
        const session = new BleSession({ deviceType: "THERMOMETER", bluetooth, upload: rec.upload, onEvent: rec.onEvent });
        assert.equal(await session.request(), false);
        assert.equal(session.state, "error");
    });

    it("keeps readings whose upload failed for a network reason and retries them", async () => {
        const measurement = new FakeCharacteristic(0x2a35);
        const bluetooth = fakeBluetooth({ service: 0x1810, characteristics: [measurement] });
        const sent = [];
        let fail = true;
        const session = new BleSession({
            deviceType: "BLOOD_PRESSURE",
            bluetooth,
            upload: async (readings) => {
                if (fail) throw Object.assign(new Error("offline"), { status: 0 });
                sent.push(readings);
                return { accepted: readings.length, rejected: [], alerts: [] };
            },
        });

        await session.request();
        measurement.emit(BP.kpa);
        await settle();
        fail = false;
        measurement.emit(BP.withTimeAndPulse);
        await settle();

        assert.equal(sent.length, 1);
        assert.equal(sent[0].length, 3, "the failed reading is resent with the new ones");
        await session.dispose();
    });

    it("ignores malformed packets without dropping the connection", async () => {
        const measurement = new FakeCharacteristic(0x2a35);
        const bluetooth = fakeBluetooth({ service: 0x1810, characteristics: [measurement] });
        const rec = recorder();
        const session = new BleSession({ deviceType: "BLOOD_PRESSURE", bluetooth, upload: rec.upload, onEvent: rec.onEvent });
        await session.request();
        measurement.emit(BP.truncated);
        await settle();
        assert.ok(rec.events.some((e) => e.type === "error" && e.stage === "parse"));
        assert.equal(session.state, "connected");
        await session.dispose();
    });
});

describe("bluetoothStatus", () => {
    it("detects missing, insecure, unavailable and available", async () => {
        assert.equal(await bluetoothStatus({}, { isSecureContext: true }), "unsupported");
        assert.equal(await bluetoothStatus({ bluetooth: { requestDevice() {} } }, { isSecureContext: false }), "insecure");
        assert.equal(await bluetoothStatus({ bluetooth: { requestDevice() {}, getAvailability: async () => false } }, {}), "unavailable");
        assert.equal(await bluetoothStatus({ bluetooth: { requestDevice() {}, getAvailability: async () => true } }, {}), "available");
        assert.equal(await bluetoothStatus({ bluetooth: { requestDevice() {} } }, {}), "available");
    });
});
