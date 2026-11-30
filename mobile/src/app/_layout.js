import * as Notifications from "expo-notifications";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AuthProvider, useAuth } from "../auth/AuthContext";
import { HealthSyncProvider } from "../health/HealthSyncContext";
import { restoreLanguage } from "../i18n/appLanguage";
import { routeForNotification } from "../push/push";
import { colors } from "../theme";

// Opens the right screen when the patient taps a push notification
// (including the one that launched the app).
const useNotificationNavigation = (enabled) => {
    useEffect(() => {
        if (!enabled) return undefined;

        const open = (response) => {
            const data = response?.notification?.request?.content?.data;
            if (data) router.push(routeForNotification(data));
        };

        open(Notifications.getLastNotificationResponse());
        const subscription = Notifications.addNotificationResponseReceivedListener(open);
        return () => subscription.remove();
    }, [enabled]);
};

// The saved language is applied before the first screen, so it doesn't
// flash in the phone's language first. Capped so a slow storage read can
// never hold back the app (the phone's language is already loaded).
const LANGUAGE_WAIT_MS = 1500;
const useLanguageRestored = () => {
    const [restored, setRestored] = useState(false);
    useEffect(() => {
        const done = () => setRestored(true);
        const timer = setTimeout(done, LANGUAGE_WAIT_MS);
        restoreLanguage().catch(() => {}).finally(() => {
            clearTimeout(timer);
            done();
        });
        return () => clearTimeout(timer);
    }, []);
    return restored;
};

const RootNavigator = () => {
    const { t } = useTranslation();
    const { status } = useAuth();
    const languageRestored = useLanguageRestored();
    const signedIn = status === "authenticated";

    useNotificationNavigation(signedIn);

    if (status === "loading" || !languageRestored) {
        return (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background }}>
                <ActivityIndicator size="large" color={colors.brand} accessibilityLabel={t("common:state.loading")} />
            </View>
        );
    }

    return (
        <Stack
            screenOptions={{
                headerTintColor: colors.brand,
                headerTitleStyle: { color: colors.text },
                contentStyle: { backgroundColor: colors.background },
            }}
        >
            <Stack.Protected guard={signedIn}>
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="appointments" options={{ title: t("common:nav.appointments") }} />
                <Stack.Screen name="prescriptions" options={{ title: t("common:nav.prescriptions") }} />
            </Stack.Protected>
            <Stack.Protected guard={!signedIn}>
                <Stack.Screen name="sign-in" options={{ headerShown: false }} />
            </Stack.Protected>
        </Stack>
    );
};

export default function RootLayout() {
    return (
        <SafeAreaProvider>
            <StatusBar style="dark" />
            <AuthProvider>
                <HealthSyncProvider>
                    <RootNavigator />
                </HealthSyncProvider>
            </AuthProvider>
        </SafeAreaProvider>
    );
}
