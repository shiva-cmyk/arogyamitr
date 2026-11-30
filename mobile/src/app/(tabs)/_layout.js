import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router/js-tabs";
import { useTranslation } from "react-i18next";

import { colors } from "../../theme";

const icon = (name) =>
    function TabIcon({ color, size }) {
        return <Ionicons name={name} color={color} size={size} />;
    };

export default function TabsLayout() {
    const { t } = useTranslation();

    return (
        <Tabs
            screenOptions={{
                tabBarActiveTintColor: colors.brand,
                tabBarInactiveTintColor: colors.muted,
                tabBarLabelStyle: { fontSize: 12, fontWeight: "600" },
                tabBarStyle: { minHeight: 60 },
                headerTitleStyle: { color: colors.text },
            }}
        >
            <Tabs.Screen
                name="index"
                options={{ title: t("nav.home"), tabBarIcon: icon("home"), tabBarAccessibilityLabel: t("nav.home") }}
            />
            <Tabs.Screen
                name="vitals"
                options={{ title: t("nav.vitals"), tabBarIcon: icon("pulse"), tabBarAccessibilityLabel: t("nav.vitals") }}
            />
            <Tabs.Screen
                name="sos"
                options={{
                    title: t("nav.sos"),
                    tabBarIcon: icon("alert-circle"),
                    tabBarActiveTintColor: colors.dangerStrong,
                    tabBarInactiveTintColor: colors.danger,
                    tabBarAccessibilityLabel: t("nav.sosLabel"),
                    headerTitle: t("nav.sosLabel"),
                }}
            />
            <Tabs.Screen
                name="inbox"
                options={{ title: t("nav.inbox"), tabBarIcon: icon("notifications"), tabBarAccessibilityLabel: t("nav.inboxLabel") }}
            />
            <Tabs.Screen
                name="settings"
                options={{ title: t("nav.settings"), tabBarIcon: icon("settings"), tabBarAccessibilityLabel: t("nav.settings") }}
            />
        </Tabs>
    );
}
