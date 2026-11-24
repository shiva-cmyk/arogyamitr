// Web Bluetooth feature detection. Chrome and Edge ship it on Android,
// Windows, macOS, ChromeOS and Linux; Safari (and every iOS browser) and
// Firefox do not. It also needs a secure context (https or localhost).

// "unsupported" | "insecure" | "unavailable" (no adapter / turned off) |
// "available"
export const bluetoothStatus = async (nav = globalThis.navigator, win = globalThis.window) => {
    if (win && win.isSecureContext === false) return "insecure";
    if (!nav?.bluetooth || typeof nav.bluetooth.requestDevice !== "function") return "unsupported";

    // getAvailability() is missing in some builds; assume yes then and let
    // requestDevice() report the problem.
    if (typeof nav.bluetooth.getAvailability !== "function") return "available";

    try {
        return (await nav.bluetooth.getAvailability()) ? "available" : "unavailable";
    } catch {
        return "available";
    }
};

export const hasWebBluetooth = (nav = globalThis.navigator) =>
    Boolean(nav?.bluetooth && typeof nav.bluetooth.requestDevice === "function");
