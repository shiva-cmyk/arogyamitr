// Picks the health data provider for this phone and stores the patient's
// sync preferences.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

import { IS_EXPO_GO } from "../config";
import { createHealthConnectProvider } from "./providers/healthConnect";
import { createHealthKitProvider } from "./providers/healthKit";
import { createMockProvider } from "./providers/mock";

const PREFS_KEY = "am.healthPrefs.v1";

// syncEnabled stays false until the patient connects a health app.
const DEFAULT_PREFS = { syncEnabled: false, useDemoData: false };

export const loadHealthPrefs = async () => {
    try {
        const raw = await AsyncStorage.getItem(PREFS_KEY);
        return { ...DEFAULT_PREFS, ...(raw ? JSON.parse(raw) : {}) };
    } catch {
        return { ...DEFAULT_PREFS };
    }
};

export const saveHealthPrefs = async (changes) => {
    const next = { ...(await loadHealthPrefs()), ...changes };
    await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next));
    return next;
};

// Demo data is a developer tool only (Expo Go, simulators).
export const canUseDemoData = () => Boolean(typeof __DEV__ !== "undefined" && __DEV__);

const cache = {};

// Returns a provider, or null when this build/phone can't read health data.
export const getHealthProvider = ({ useDemoData } = {}) => {
    if (useDemoData && canUseDemoData()) return (cache.mock ||= createMockProvider());
    if (IS_EXPO_GO) return null;
    if (Platform.OS === "android") return (cache.android ||= createHealthConnectProvider());
    if (Platform.OS === "ios") return (cache.ios ||= createHealthKitProvider());
    return null;
};

export const unsupportedReasonKey = () =>
    IS_EXPO_GO ? "health:availability.expoGo" : "health:availability.unsupported";

// English, for logs; the UI shows unsupportedReasonKey().
export const unsupportedReason = () =>
    IS_EXPO_GO
        ? "Expo Go can't read Health Connect or Apple Health. Install the development build, or turn on demo data (developers only)."
        : "This device can't share health data.";
