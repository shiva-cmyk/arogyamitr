// Expo app config. Native projects (android/, ios/) are generated from this
// file by `npx expo prebuild` and are never edited by hand or committed.
//
// Build-time env (see README):
//   EXPO_PUBLIC_API_URL       backend origin, e.g. https://api.arogyamitra.in
//   EAS_PROJECT_ID            from `eas init`; needed for Expo push tokens
//   GOOGLE_MAPS_ANDROID_KEY   Google Maps SDK key for the ambulance map
//   PRIVACY_POLICY_URL        shown on the Health Connect / HealthKit rationale
const IS_DEV_VARIANT = process.env.APP_VARIANT === "development";

// Read-only Health Connect permissions, one per synced record type, plus
// history (older than 30 days) and background reads.
const HEALTH_CONNECT_PERMISSIONS = [
    "android.permission.health.READ_HEART_RATE",
    "android.permission.health.READ_RESTING_HEART_RATE",
    "android.permission.health.READ_OXYGEN_SATURATION",
    "android.permission.health.READ_BLOOD_PRESSURE",
    "android.permission.health.READ_BODY_TEMPERATURE",
    "android.permission.health.READ_RESPIRATORY_RATE",
    "android.permission.health.READ_STEPS",
    "android.permission.health.READ_SLEEP",
    "android.permission.health.READ_WEIGHT",
    "android.permission.health.READ_BLOOD_GLUCOSE",
    "android.permission.health.READ_HEART_RATE_VARIABILITY",
    "android.permission.health.READ_HEALTH_DATA_HISTORY",
    "android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND",
];

const HEALTH_SHARE_TEXT =
    "Arogya Mitra reads heart rate, SpO2, blood pressure, temperature, breathing rate, HRV, steps, sleep, weight and blood glucose from your watch and health devices, and shares them only with doctors you allow. This lets your care team spot warning signs early.";

const LOCATION_TEXT =
    "Your location is sent with an SOS so the nearest emergency hospital can send an ambulance to you.";

module.exports = () => ({
    expo: {
        name: IS_DEV_VARIANT ? "Arogya Mitra (Dev)" : "Arogya Mitra",
        slug: "arogya-mitra",
        scheme: "arogyamitra",
        version: "1.0.0",
        orientation: "portrait",
        icon: "./assets/icon.png",
        userInterfaceStyle: "light",
        splash: {
            image: "./assets/splash-icon.png",
            resizeMode: "contain",
            backgroundColor: "#ffffff",
        },
        ios: {
            bundleIdentifier: IS_DEV_VARIANT ? "in.arogyamitra.patient.dev" : "in.arogyamitra.patient",
            supportsTablet: false,
            infoPlist: {
                NSLocationWhenInUseUsageDescription: LOCATION_TEXT,
                ITSAppUsesNonExemptEncryption: false,
                // Lets the system use the app's Hindi / Telugu strings.
                CFBundleAllowMixedLocalizations: true,
            },
        },
        android: {
            package: IS_DEV_VARIANT ? "in.arogyamitra.patient.dev" : "in.arogyamitra.patient",
            adaptiveIcon: {
                backgroundColor: "#E6F4FE",
                foregroundImage: "./assets/android-icon-foreground.png",
                backgroundImage: "./assets/android-icon-background.png",
                monochromeImage: "./assets/android-icon-monochrome.png",
            },
            permissions: [
                "android.permission.ACCESS_FINE_LOCATION",
                "android.permission.ACCESS_COARSE_LOCATION",
                "android.permission.POST_NOTIFICATIONS",
                ...HEALTH_CONNECT_PERMISSIONS,
            ],
            // We never track location in the background, record audio, etc.
            blockedPermissions: [
                "android.permission.ACCESS_BACKGROUND_LOCATION",
                "android.permission.RECORD_AUDIO",
                "android.permission.SYSTEM_ALERT_WINDOW",
            ],
            config: {
                googleMaps: {
                    apiKey: process.env.GOOGLE_MAPS_ANDROID_KEY || "",
                },
            },
        },
        plugins: [
            "expo-router",
            "expo-secure-store",
            "expo-background-task",
            [
                "expo-location",
                {
                    locationWhenInUsePermission: LOCATION_TEXT,
                    // Only "while using the app": no background location.
                    locationAlwaysAndWhenInUsePermission: false,
                    locationAlwaysPermission: false,
                    isIosBackgroundLocationEnabled: false,
                    isAndroidBackgroundLocationEnabled: false,
                },
            ],
            [
                "expo-notifications",
                {
                    color: "#0F766E",
                    defaultChannel: "default",
                },
            ],
            // Adds the Health Connect permissions-rationale intent filter and
            // the Android 14+ VIEW_PERMISSION_USAGE activity alias.
            "react-native-health-connect",
            [
                "@kingstinct/react-native-healthkit",
                {
                    NSHealthShareUsageDescription: HEALTH_SHARE_TEXT,
                    // Read-only: we never write to HealthKit.
                    NSHealthUpdateUsageDescription: false,
                    // HealthKit background delivery entitlement.
                    background: true,
                },
            ],
            // App languages (also lets Android 13+ users pick the app's
            // language in system settings; read at start-up when the patient
            // hasn't chosen one in the app).
            [
                "expo-localization",
                {
                    supportedLocales: {
                        ios: ["en", "hi", "te"],
                        android: ["en", "hi", "te"],
                    },
                },
            ],
            [
                "expo-build-properties",
                {
                    // Health Connect needs API 26+.
                    android: { minSdkVersion: 26 },
                },
            ],
        ],
        // Hindi and Telugu text for the iOS location and HealthKit permission
        // prompts (the English text above is the default).
        locales: {
            hi: "./src/locales/native/hi.json",
            te: "./src/locales/native/te.json",
        },
        experiments: {
            typedRoutes: false,
        },
        extra: {
            apiUrl: process.env.EXPO_PUBLIC_API_URL,
            privacyPolicyUrl:
                process.env.PRIVACY_POLICY_URL || "https://arogyamitra.in/privacy",
            eas: process.env.EAS_PROJECT_ID ? { projectId: process.env.EAS_PROJECT_ID } : undefined,
        },
    },
});
