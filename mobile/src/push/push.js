// Push notifications via Expo. The backend (services/push.js) sends every
// stored notification to the tokens registered with POST /api/devices.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { endpoints } from "../api";
import { EAS_PROJECT_ID, IS_EXPO_GO } from "../config";

const TOKEN_KEY = "am.expoPushToken";

// Show alerts even while the app is open.
Notifications.setNotificationHandler({
    // The channel decides the actual sound; on Android, false here would
    // also hide the heads-up banner.
    handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
    }),
});

// Android channels matching the backend's channelId. "critical" is used for
// CRITICAL vital alerts and SOS updates: max importance, sound, vibration,
// shown on the lock screen and allowed through Do Not Disturb if the user
// permits it.
export const setUpNotificationChannels = async () => {
    if (Platform.OS !== "android") return;

    await Promise.all([
        Notifications.setNotificationChannelAsync("critical", {
            name: "Urgent health alerts and SOS",
            importance: Notifications.AndroidImportance.MAX,
            sound: "default",
            vibrationPattern: [0, 500, 250, 500, 250, 500],
            enableVibrate: true,
            bypassDnd: true,
            lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        }),
        Notifications.setNotificationChannelAsync("alerts", {
            name: "Important updates",
            importance: Notifications.AndroidImportance.HIGH,
            sound: "default",
            enableVibrate: true,
        }),
        Notifications.setNotificationChannelAsync("default", {
            name: "General",
            importance: Notifications.AndroidImportance.DEFAULT,
        }),
    ]);
};

// Asks permission, gets the Expo push token and registers it with the
// backend. Returns { token } or { error } (never throws).
export const registerForPush = async () => {
    try {
        await setUpNotificationChannels();

        if (!Device.isDevice) return { error: "Push notifications need a real phone." };
        if (IS_EXPO_GO && Platform.OS === "android") {
            return { error: "Expo Go on Android can't receive push notifications. Use the development build." };
        }

        let { status } = await Notifications.getPermissionsAsync();
        if (status !== "granted") ({ status } = await Notifications.requestPermissionsAsync());
        if (status !== "granted") return { error: "Notifications are turned off for Arogya Mitra." };

        if (!EAS_PROJECT_ID) return { error: "Push is not configured for this build (missing EAS project id)." };

        const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: EAS_PROJECT_ID });
        await endpoints.registerDevice(Platform.OS, token);
        await AsyncStorage.setItem(TOKEN_KEY, token);

        return { token };
    } catch (error) {
        return { error: error?.message || "Couldn't turn on notifications." };
    }
};

// On sign-out: stop pushes to this phone for this account.
export const unregisterPush = async () => {
    try {
        const token = await AsyncStorage.getItem(TOKEN_KEY);
        if (token) await endpoints.removeDevice(token);
    } catch {
        // Best effort: the token moves to the next user who signs in anyway.
    } finally {
        await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
    }
};

export { routeForNotification } from "../lib/notificationRoute";
