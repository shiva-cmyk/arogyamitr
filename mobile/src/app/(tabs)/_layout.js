import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router/js-tabs";

import { colors } from "../../theme";

const icon = (name) =>
    function TabIcon({ color, size }) {
        return <Ionicons name={name} color={color} size={size} />;
    };

export default function TabsLayout() {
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
                options={{ title: "Home", tabBarIcon: icon("home"), tabBarAccessibilityLabel: "Home" }}
            />
            <Tabs.Screen
                name="vitals"
                options={{ title: "Vitals", tabBarIcon: icon("pulse"), tabBarAccessibilityLabel: "Vitals" }}
            />
            <Tabs.Screen
                name="sos"
                options={{
                    title: "SOS",
                    tabBarIcon: icon("alert-circle"),
                    tabBarActiveTintColor: colors.dangerStrong,
                    tabBarInactiveTintColor: colors.danger,
                    tabBarAccessibilityLabel: "Emergency SOS",
                    headerTitle: "Emergency SOS",
                }}
            />
            <Tabs.Screen
                name="inbox"
                options={{ title: "Inbox", tabBarIcon: icon("notifications"), tabBarAccessibilityLabel: "Notifications" }}
            />
            <Tabs.Screen
                name="settings"
                options={{ title: "Settings", tabBarIcon: icon("settings"), tabBarAccessibilityLabel: "Settings" }}
            />
        </Tabs>
    );
}
