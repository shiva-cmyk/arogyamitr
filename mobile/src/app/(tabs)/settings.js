import { useState } from "react";
import { Alert, Linking, Platform, StyleSheet, Switch, Text, View } from "react-native";

import { useAuth } from "../../auth/AuthContext";
import { Banner, Button, Card, Muted, Row, Screen } from "../../components/ui";
import { API_URL, PRIVACY_POLICY_URL } from "../../config";
import { canUseDemoData } from "../../health";
import { useHealthSync } from "../../health/HealthSyncContext";
import { ALL_VITAL_TYPES, VITAL_TYPES } from "../../health/vitalTypes";
import { formatRelative } from "../../lib/format";
import { colors, space, TOUCH } from "../../theme";

const ToggleRow = ({ label, hint, value, onValueChange }) => (
    <View style={styles.toggle}>
        <View style={{ flex: 1 }}>
            <Text style={styles.toggleLabel}>{label}</Text>
            {hint ? <Muted style={{ fontSize: 13 }}>{hint}</Muted> : null}
        </View>
        <Switch
            value={value}
            onValueChange={onValueChange}
            accessibilityLabel={label}
            accessibilityHint={hint}
            trackColor={{ true: colors.brand }}
        />
    </View>
);

const HealthCard = () => {
    const {
        prefs,
        provider,
        availability,
        permissions,
        syncState,
        connect,
        refreshStatus,
        setSyncEnabled,
        setUseDemoData,
    } = useHealthSync();
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState(null);

    const onConnect = async () => {
        setBusy(true);
        setMessage(null);
        const result = await connect();
        setBusy(false);
        setMessage(result.error ? { tone: "warning", text: result.error } : { tone: "success", text: "Connected. Your readings will sync automatically." });
    };

    const granted = permissions?.granted || [];
    const platformName = Platform.OS === "ios" ? "Apple Health" : "Health Connect";

    return (
        <Card title="Health data">
            <Row label="Source" value={provider?.label || platformName} />
            <Row
                label="Status"
                value={
                    !availability
                        ? "Checking…"
                        : !availability.available
                            ? "Not available"
                            : prefs?.syncEnabled
                                ? "Syncing"
                                : "Not connected"
                }
            />
            {availability && !availability.available ? <Banner tone="warning">{availability.reason}</Banner> : null}
            {availability?.canInstall && provider?.installUrl ? (
                <Button title="Get Health Connect" variant="secondary" onPress={() => Linking.openURL(provider.installUrl)} />
            ) : null}
            {message ? <Banner tone={message.tone}>{message.text}</Banner> : null}

            {availability?.available ? (
                <>
                    <Button
                        title={granted.length ? "Review permissions" : `Connect ${provider?.label || platformName}`}
                        onPress={onConnect}
                        loading={busy}
                        accessibilityHint="Asks your phone for permission to read health data"
                    />
                    {prefs ? (
                        <ToggleRow
                            label="Sync automatically"
                            hint="About every 15 minutes in the background, when your phone allows it"
                            value={Boolean(prefs.syncEnabled)}
                            onValueChange={setSyncEnabled}
                        />
                    ) : null}

                    <Text style={styles.subhead}>Permissions</Text>
                    {permissions?.readAccessIsHidden ? (
                        <Muted>
                            Apple doesn't tell apps which types you allowed. To check or change them, open the Health app,
                            then Profile, Apps, Arogya Mitra.
                        </Muted>
                    ) : null}
                    {ALL_VITAL_TYPES.map((type) => (
                        <Row
                            key={type}
                            label={VITAL_TYPES[type].label}
                            value={permissions?.readAccessIsHidden ? (granted.length ? "Asked" : "Not asked") : granted.includes(type) ? "Allowed" : "Not allowed"}
                        />
                    ))}
                    {permissions && !permissions.readAccessIsHidden ? (
                        <>
                            <Row label="Older history (30+ days)" value={permissions.historyAccess ? "Allowed" : "Not allowed"} />
                            <Row label="Read in background" value={permissions.backgroundAccess ? "Allowed" : "Not allowed"} />
                        </>
                    ) : null}
                    {permissions && !permissions.readAccessIsHidden && !permissions.backgroundAccess && granted.length > 0 ? (
                        <Muted>Without background access, readings sync when you open the app.</Muted>
                    ) : null}
                    <Button title={`Open ${provider?.label || platformName}`} variant="ghost" onPress={() => provider?.openSettings()} />
                    <Button title="Refresh status" variant="ghost" onPress={refreshStatus} />
                    <Muted>Last successful sync: {formatRelative(syncState?.lastSuccessAt)}</Muted>
                </>
            ) : null}

            {canUseDemoData() ? (
                <ToggleRow
                    label="Demo data (developers only)"
                    hint="Sends made-up readings tagged DEMO_MOCK. Never use with a real patient account."
                    value={Boolean(prefs?.useDemoData)}
                    onValueChange={(on) =>
                        on
                            ? Alert.alert("Use demo data?", "Made-up readings will be uploaded to this account.", [
                                { text: "Cancel", style: "cancel" },
                                { text: "Use demo data", onPress: () => setUseDemoData(true) },
                            ])
                            : setUseDemoData(false)
                    }
                />
            ) : null}
        </Card>
    );
};

export default function Settings() {
    const { user, logout, pushStatus, retryPush } = useAuth();
    const [signingOut, setSigningOut] = useState(false);

    const confirmSignOut = () =>
        Alert.alert("Sign out?", "Watch sync and notifications stop on this phone until you sign in again.", [
            { text: "Stay signed in", style: "cancel" },
            {
                text: "Sign out",
                style: "destructive",
                onPress: async () => {
                    setSigningOut(true);
                    await logout();
                },
            },
        ]);

    return (
        <Screen>
            <Card title="Account">
                <Row label="Name" value={user?.name} />
                <Row label="Email" value={user?.email} />
            </Card>

            <HealthCard />

            <Card title="Notifications">
                <Row label="Push notifications" value={pushStatus?.token ? "On" : pushStatus ? "Off" : "Checking…"} />
                {pushStatus?.error ? <Muted>{pushStatus.error}</Muted> : null}
                {pushStatus?.error ? (
                    <>
                        <Button title="Try again" variant="secondary" onPress={retryPush} />
                        <Button title="Open phone settings" variant="ghost" onPress={() => Linking.openSettings()} />
                    </>
                ) : null}
            </Card>

            <Card title="Privacy">
                <Muted>
                    Your health readings are shared only with doctors you allow (Privacy & sharing on the website), and you
                    can revoke access any time.
                </Muted>
                <Button title="Privacy policy" variant="ghost" onPress={() => Linking.openURL(PRIVACY_POLICY_URL)} />
            </Card>

            <Button title="Sign out" variant="secondary" onPress={confirmSignOut} loading={signingOut} />
            <Muted style={{ fontSize: 12, textAlign: "center" }}>Server: {API_URL}</Muted>
        </Screen>
    );
}

const styles = StyleSheet.create({
    toggle: { minHeight: TOUCH, flexDirection: "row", alignItems: "center", gap: space.md },
    toggleLabel: { fontSize: 15, color: colors.text, fontWeight: "600" },
    subhead: { fontSize: 14, fontWeight: "700", color: colors.muted, marginTop: space.sm },
});
