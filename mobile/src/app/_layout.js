import * as Notifications from "expo-notifications";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AuthProvider, useAuth } from "../auth/AuthContext";
import { HealthSyncProvider } from "../health/HealthSyncContext";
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

const RootNavigator = () => {
    const { status } = useAuth();
    const signedIn = status === "authenticated";

    useNotificationNavigation(signedIn);

    if (status === "loading") {
        return (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background }}>
                <ActivityIndicator size="large" color={colors.brand} accessibilityLabel="Loading" />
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
                <Stack.Screen name="appointments" options={{ title: "Appointments" }} />
                <Stack.Screen name="prescriptions" options={{ title: "Prescriptions" }} />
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
