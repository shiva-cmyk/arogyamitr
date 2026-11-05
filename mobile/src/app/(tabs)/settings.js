import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Linking, StyleSheet, Switch, Text, View } from "react-native";

import { useAuth } from "../../auth/AuthContext";
import { LanguageSwitcher } from "../../components/LanguageSwitcher";
import { Banner, Button, Card, Muted, Row, Screen } from "../../components/ui";
import { API_URL, PRIVACY_POLICY_URL } from "../../config";
import { canUseDemoData } from "../../health";
import { availabilityText, providerName } from "../../health/healthText";
import { useHealthSync } from "../../health/HealthSyncContext";
import { ALL_VITAL_TYPES } from "../../health/vitalTypes";
import { formatRelative, vitalLabel } from "../../lib/format";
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
    const { t } = useTranslation("health");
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
    // { tone, key } (the app's own text) or { tone, text } (from the OS).
    const [message, setMessage] = useState(null);

    const onConnect = async () => {
        setBusy(true);
        setMessage(null);
        const result = await connect();
        setBusy(false);
        if (result.errorKey) setMessage({ tone: "warning", key: result.errorKey });
        else if (result.error) setMessage({ tone: "warning", text: result.error });
        else setMessage({ tone: "success", key: "health:settings.connected" });
    };

    const granted = permissions?.granted || [];
    const name = providerName(provider, t);
    const allowedText = (allowed) => (allowed ? t("settings.allowed") : t("settings.notAllowed"));

    let statusText = t("settings.statusNotConnected");
    if (!availability) statusText = t("common:state.checking");
    else if (!availability.available) statusText = t("settings.statusUnavailable");
    else if (prefs?.syncEnabled) statusText = t("settings.statusSyncing");

    const permissionText = (type) => {
        if (permissions?.readAccessIsHidden) return granted.length ? t("settings.asked") : t("settings.notAsked");
        return allowedText(granted.includes(type));
    };

    const confirmDemoData = (on) =>
        on
            ? Alert.alert(t("settings.demoConfirmTitle"), t("settings.demoConfirmBody"), [
                { text: t("common:actions.cancel"), style: "cancel" },
                { text: t("settings.demoConfirm"), onPress: () => setUseDemoData(true) },
            ])
            : setUseDemoData(false);

    return (
        <Card title={t("settings.title")}>
            <Muted>{t("settings.explainer")}</Muted>
            <Row label={t("settings.source")} value={name} />
            <Row label={t("settings.status")} value={statusText} />
            {availability && !availability.available ? <Banner tone="warning">{availabilityText(availability, t)}</Banner> : null}
            {availability?.canInstall && provider?.installUrl ? (
                <Button title={t("settings.getHealthConnect")} variant="secondary" onPress={() => Linking.openURL(provider.installUrl)} />
            ) : null}
            {message ? <Banner tone={message.tone}>{message.key ? t(message.key) : message.text}</Banner> : null}

            {availability?.available ? (
                <>
                    <Button
                        title={granted.length ? t("settings.reviewPermissions") : t("settings.connect", { provider: name })}
                        onPress={onConnect}
                        loading={busy}
                        accessibilityHint={t("settings.connectHint")}
                    />
                    {prefs ? (
                        <ToggleRow
                            label={t("settings.autoSync")}
                            hint={t("settings.autoSyncHint")}
                            value={Boolean(prefs.syncEnabled)}
                            onValueChange={setSyncEnabled}
                        />
                    ) : null}

                    <Text style={styles.subhead}>{t("settings.permissions")}</Text>
                    {permissions?.readAccessIsHidden ? <Muted>{t("settings.appleHidden")}</Muted> : null}
                    {ALL_VITAL_TYPES.map((type) => (
                        <Row key={type} label={vitalLabel(type)} value={permissionText(type)} />
                    ))}
                    {permissions && !permissions.readAccessIsHidden ? (
                        <>
                            <Row label={t("settings.history")} value={allowedText(permissions.historyAccess)} />
                            <Row label={t("settings.background")} value={allowedText(permissions.backgroundAccess)} />
                        </>
                    ) : null}
                    {permissions && !permissions.readAccessIsHidden && !permissions.backgroundAccess && granted.length > 0 ? (
                        <Muted>{t("settings.noBackground")}</Muted>
                    ) : null}
                    <Button title={t("settings.openProvider", { provider: name })} variant="ghost" onPress={() => provider?.openSettings()} />
                    <Button title={t("settings.refresh")} variant="ghost" onPress={refreshStatus} />
                    <Muted>{t("settings.lastSuccess", { time: formatRelative(syncState?.lastSuccessAt) })}</Muted>
                </>
            ) : null}

            {canUseDemoData() ? (
                <ToggleRow
                    label={t("settings.demoLabel")}
                    hint={t("settings.demoHint")}
                    value={Boolean(prefs?.useDemoData)}
                    onValueChange={confirmDemoData}
                />
            ) : null}
        </Card>
    );
};

export default function Settings() {
    const { t } = useTranslation("settings");
    const { user, logout, pushStatus, retryPush } = useAuth();
    const [signingOut, setSigningOut] = useState(false);

    const confirmSignOut = () =>
        Alert.alert(t("signOut.title"), t("signOut.body"), [
            { text: t("signOut.stay"), style: "cancel" },
            {
                text: t("signOut.confirm"),
                style: "destructive",
                onPress: async () => {
                    setSigningOut(true);
                    await logout();
                },
            },
        ]);

    let pushText = t("common:state.checking");
    if (pushStatus?.token) pushText = t("notifications.on");
    else if (pushStatus) pushText = t("notifications.off");
    const pushProblem = pushStatus?.errorKey ? t(pushStatus.errorKey) : pushStatus?.error;

    return (
        <Screen>
            <Card title={t("common:language.label")}>
                <LanguageSwitcher />
                <Muted style={{ fontSize: 13 }}>{t("language.hint")}</Muted>
            </Card>

            <Card title={t("account.title")}>
                <Row label={t("account.name")} value={user?.name} />
                <Row label={t("account.email")} value={user?.email} />
            </Card>

            <HealthCard />

            <Card title={t("notifications.title")}>
                <Row label={t("notifications.push")} value={pushText} />
                {pushProblem ? <Muted>{pushProblem}</Muted> : null}
                {pushProblem ? (
                    <>
                        <Button title={t("common:actions.tryAgain")} variant="secondary" onPress={retryPush} />
                        <Button title={t("notifications.openPhoneSettings")} variant="ghost" onPress={() => Linking.openSettings()} />
                    </>
                ) : null}
            </Card>

            <Card title={t("privacy.title")}>
                <Muted>{t("privacy.body")}</Muted>
                <Button title={t("privacy.policy")} variant="ghost" onPress={() => Linking.openURL(PRIVACY_POLICY_URL)} />
            </Card>

            <Button title={t("signOut.button")} variant="secondary" onPress={confirmSignOut} loading={signingOut} />
            <Muted style={{ fontSize: 12, textAlign: "center" }}>{t("server", { url: API_URL })}</Muted>
        </Screen>
    );
}

const styles = StyleSheet.create({
    toggle: { minHeight: TOUCH, flexDirection: "row", alignItems: "center", gap: space.md },
    toggleLabel: { fontSize: 15, color: colors.text, fontWeight: "600" },
    subhead: { fontSize: 14, fontWeight: "700", color: colors.muted, marginTop: space.sm },
});
