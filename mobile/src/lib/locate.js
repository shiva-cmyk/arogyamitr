import * as Location from "expo-location";

const withTimeout = (promise, ms) =>
    Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
    ]);

const fail = (kind) => Object.assign(new Error(kind), { kind });

const LAST_KNOWN_MAX_AGE_MS = 5 * 60 * 1000;

// Best location within ~15 s for an SOS:
// 1. GPS (high accuracy) for up to 8 s;
// 2. a fix from the last 5 minutes, if the phone has one;
// 3. network/Wi-Fi location (balanced) for up to 7 s.
// Returns { coords, approximate } or throws { kind: denied | off | unavailable }.
export const locateForSos = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") throw fail("denied");

    if (!(await Location.hasServicesEnabledAsync())) {
        // Android shows a one-tap "turn on location" dialog.
        await Location.enableNetworkProviderAsync().catch(() => {});
        if (!(await Location.hasServicesEnabledAsync())) throw fail("off");
    }

    const lastKnown = Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS }).catch(() => null);

    try {
        const precise = await withTimeout(
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest }),
            8000
        );
        return { coords: precise.coords, approximate: false };
    } catch {
        // Fall through to coarser options.
    }

    const recent = await lastKnown;
    if (recent) return { coords: recent.coords, approximate: true };

    try {
        const coarse = await withTimeout(
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
            7000
        );
        return { coords: coarse.coords, approximate: true };
    } catch {
        throw fail("unavailable");
    }
};

// SAFETY-CRITICAL text (sos:location.*): every message ends by telling the
// patient to call 108 / 112.
export const LOCATION_ERRORS = {
    denied: { titleKey: "sos:location.deniedTitle", bodyKey: "sos:location.deniedBody" },
    off: { titleKey: "sos:location.offTitle", bodyKey: "sos:location.offBody" },
    unavailable: { titleKey: "sos:location.unavailableTitle", bodyKey: "sos:location.unavailableBody" },
};
