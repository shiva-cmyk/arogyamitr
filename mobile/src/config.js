import Constants from "expo-constants";
import { Platform } from "react-native";

// Android emulators reach the host machine at 10.0.2.2, not localhost.
const DEFAULT_API_URL = Platform.OS === "android" ? "http://10.0.2.2:5000" : "http://localhost:5000";

export const API_URL = (
    process.env.EXPO_PUBLIC_API_URL ||
    Constants.expoConfig?.extra?.apiUrl ||
    DEFAULT_API_URL
).replace(/\/+$/, "");

export const PRIVACY_POLICY_URL =
    Constants.expoConfig?.extra?.privacyPolicyUrl || "https://arogyamitra.in/privacy";

export const EAS_PROJECT_ID =
    Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId || null;

// Expo Go cannot load Health Connect / HealthKit native code.
export const IS_EXPO_GO = Constants.executionEnvironment === "storeClient";

// India's emergency numbers: 108 ambulance, 112 all-emergency.
// Text keys are in the "sos" namespace; the numbers are never translated.
export const EMERGENCY_NUMBERS = [
    { number: "108", labelKey: "sos:call.call108", hintKey: "sos:call.ambulance", a11yKey: "sos:call.call108Label" },
    { number: "112", labelKey: "sos:call.call112", hintKey: "sos:call.allEmergencies", a11yKey: "sos:call.call112Label" },
];
