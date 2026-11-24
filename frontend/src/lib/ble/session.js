// One Bluetooth device connection: picks a device through the browser's
// chooser, connects, subscribes to the profile's measurements (and battery),
// parses each value, and uploads readings through an injected `upload`
// function. Streamed readings (heart-rate straps, continuous oximetry) are
// thinned to one per minute and sent in batches; one-shot measurements
// (BP, spot-check SpO2, temperature, weight) are sent at once; glucose
// meters are asked for their stored records via RACP and sent together.
//
// No React, no API client: the hook in pages/patient/devices wires it up.
// Events go to onEvent({ type, ... }):
//   state        { state: idle|requesting|connecting|connected|disconnected|error }
//   device       { name }
//   measurement  { characteristic, parsed, readings }
//   battery      { level }
//   uploaded     { result, count }
//   uploadFailed { error, count }
//   racp         { result }
//   error        { error, stage }
import { parseBatteryLevel, parseRacpResponse, racpReportAllRecords, BleParseError } from "./parsers.js";
import { BATTERY_LEVEL, BATTERY_SERVICE, DEVICE_PROFILES, RACP_CHARACTERISTIC, requestOptionsFor } from "./profiles.js";
import { MinuteBuffer, readingsFrom, toUploadReadings } from "./readings.js";

const STREAM_FLUSH_MS = 60 * 1000;
const RECORDS_IDLE_MS = 3000;
const MAX_BATCH = 500;

export class BleSession {
    constructor({ deviceType, bluetooth = globalThis.navigator?.bluetooth, upload, onEvent = () => {}, clock = () => new Date() }) {
        if (!DEVICE_PROFILES[deviceType]) throw new Error(`Unknown device type: ${deviceType}`);

        this.deviceType = deviceType;
        this.profile = DEVICE_PROFILES[deviceType];
        this.bluetooth = bluetooth;
        this.upload = upload;
        this.onEvent = onEvent;
        this.clock = clock;
        this.device = null;
        this.state = "idle";
        this.stream = new MinuteBuffer();
        this.records = [];
        this.retry = [];
        this.timers = { stream: null, records: null };
        this.subscriptions = [];
        this.userDisconnected = false;
        this.onDisconnected = this.onDisconnected.bind(this);
    }

    setState(state) {
        this.state = state;
        this.onEvent({ type: "state", state });
    }

    // Opens the browser's device chooser, then connects. Resolves false if
    // the person closed the chooser.
    async request() {
        this.setState("requesting");

        try {
            this.device = await this.bluetooth.requestDevice(requestOptionsFor(this.deviceType));
        } catch (error) {
            // NotFoundError: chooser cancelled or nothing chosen.
            if (error?.name === "NotFoundError") {
                this.setState("idle");
                return false;
            }
            this.fail(error, "request");
            return false;
        }

        this.device.addEventListener("gattserverdisconnected", this.onDisconnected);
        this.onEvent({ type: "device", name: this.device.name || null });
        return this.connect();
    }

    async connect() {
        if (!this.device) return false;

        this.userDisconnected = false;
        this.setState("connecting");

        try {
            const server = await this.device.gatt.connect();
            const service = await server.getPrimaryService(this.profile.service);
            let subscribed = 0;

            for (const spec of this.profile.characteristics) {
                let characteristic;

                try {
                    characteristic = await service.getCharacteristic(spec.uuid);
                } catch (error) {
                    if (spec.optional) continue;
                    throw error;
                }

                const listener = (event) => this.handleValue(spec, event.target.value);
                characteristic.addEventListener("characteristicvaluechanged", listener);
                await characteristic.startNotifications();
                this.subscriptions.push({ characteristic, listener });
                subscribed += 1;
            }

            if (subscribed === 0) throw new Error("The device offers no supported measurement");

            await this.subscribeBattery(server);

            this.timers.stream = setInterval(() => this.flushStream(), STREAM_FLUSH_MS);
            this.setState("connected");

            if (this.profile.racp) await this.requestStoredRecords(service);

            return true;
        } catch (error) {
            this.fail(error, "connect");
            try {
                this.device.gatt.disconnect();
            } catch {
                // already gone
            }
            return false;
        }
    }

    async subscribeBattery(server) {
        try {
            const service = await server.getPrimaryService(BATTERY_SERVICE);
            const characteristic = await service.getCharacteristic(BATTERY_LEVEL);
            const level = parseBatteryLevel(await characteristic.readValue());
            this.onEvent({ type: "battery", level });

            const listener = (event) => this.onEvent({ type: "battery", level: parseBatteryLevel(event.target.value) });
            characteristic.addEventListener("characteristicvaluechanged", listener);
            await characteristic.startNotifications().catch(() => {});
            this.subscriptions.push({ characteristic, listener });
        } catch {
            // Battery is optional.
        }
    }

    // Glucose meters only send stored records when asked: subscribe to RACP
    // indications, then write "report stored records: all".
    async requestStoredRecords(service) {
        const racp = await service.getCharacteristic(RACP_CHARACTERISTIC);
        const listener = (event) => {
            let response;
            try {
                response = parseRacpResponse(event.target.value);
            } catch (error) {
                this.onEvent({ type: "error", error, stage: "racp" });
                return;
            }
            if (response.result) {
                this.onEvent({ type: "racp", result: response.result });
                this.flushRecords();
            }
        };

        racp.addEventListener("characteristicvaluechanged", listener);
        await racp.startNotifications();
        this.subscriptions.push({ characteristic: racp, listener });

        const command = racpReportAllRecords();
        if (typeof racp.writeValueWithResponse === "function") await racp.writeValueWithResponse(command);
        else await racp.writeValue(command);
    }

    handleValue(spec, value) {
        let parsed;

        try {
            parsed = spec.parse(value);
        } catch (error) {
            this.onEvent({ type: "error", error, stage: error instanceof BleParseError ? "parse" : "read" });
            return;
        }

        const readings = readingsFrom(this.deviceType, spec.uuid, parsed, {
            deviceName: this.device?.name,
            now: this.clock(),
        });

        this.onEvent({ type: "measurement", characteristic: spec.uuid, parsed, readings });

        if (readings.length === 0) return;

        if (spec.stream) {
            this.stream.add(readings);
        } else if (this.profile.racp) {
            // Stored records arrive in a burst; send them together when the
            // meter says it is done (or goes quiet).
            this.records.push(...readings);
            clearTimeout(this.timers.records);
            this.timers.records = setTimeout(() => this.flushRecords(), RECORDS_IDLE_MS);
        } else {
            this.send(readings);
        }
    }

    flushStream(all = false) {
        const readings = all ? this.stream.takeAll() : this.stream.takeCompleted(this.clock());
        return this.send(readings);
    }

    flushRecords() {
        clearTimeout(this.timers.records);
        const readings = this.records;
        this.records = [];
        return this.send(readings);
    }

    // Uploads (with anything that failed before). Failed readings are kept
    // and retried on the next send.
    async send(readings) {
        const batch = [...this.retry, ...readings];
        this.retry = [];

        if (batch.length === 0) return null;

        for (let start = 0; start < batch.length; start += MAX_BATCH) {
            const chunk = batch.slice(start, start + MAX_BATCH);

            try {
                const result = await this.upload(await toUploadReadings(chunk, this.device?.id));
                this.onEvent({ type: "uploaded", result, count: chunk.length });
            } catch (error) {
                // A 4xx means the readings themselves were refused; retrying
                // won't help. Network/server errors are retried.
                if (!(error?.status >= 400 && error.status < 500)) this.retry.push(...chunk);
                this.onEvent({ type: "uploadFailed", error, count: chunk.length });
            }
        }

        return true;
    }

    stopTimers() {
        clearInterval(this.timers.stream);
        this.timers.stream = null;
    }

    unsubscribe() {
        for (const { characteristic, listener } of this.subscriptions) {
            characteristic.removeEventListener("characteristicvaluechanged", listener);
        }
        this.subscriptions = [];
    }

    async onDisconnected() {
        this.stopTimers();
        this.unsubscribe();
        // Keep "error" visible when the link dropped because setup failed.
        if (this.state !== "error") this.setState("disconnected");
        await Promise.all([this.flushStream(true), this.records.length ? this.flushRecords() : null]);
    }

    async disconnect() {
        this.userDisconnected = true;

        if (this.device?.gatt?.connected) {
            // Fires gattserverdisconnected, which flushes.
            this.device.gatt.disconnect();
        } else {
            await this.onDisconnected();
        }
    }

    // Forget the device entirely (page closed or another device chosen).
    async dispose() {
        await this.disconnect().catch(() => {});
        this.device?.removeEventListener("gattserverdisconnected", this.onDisconnected);
        clearTimeout(this.timers.records);
    }

    fail(error, stage) {
        this.stopTimers();
        this.unsubscribe();
        this.onEvent({ type: "error", error, stage });
        this.setState("error");
    }
}
