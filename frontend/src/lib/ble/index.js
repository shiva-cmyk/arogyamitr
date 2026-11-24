// Web Bluetooth health devices. See README section "Browser device
// connectivity" and docs/DECISIONS.md D18.
export { bluetoothStatus, hasWebBluetooth } from "./support.js";
export { DEVICE_PROFILES, DEVICE_TYPES } from "./profiles.js";
export { BleSession } from "./session.js";
export { readingsFrom, thinPerMinute, toUploadReadings } from "./readings.js";
