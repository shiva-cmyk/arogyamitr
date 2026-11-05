import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { endpoints } from "../../api";
import { useAuth } from "../../auth/AuthContext";
import { Banner, Button, Card, Empty, ErrorState, Muted, Row, Screen } from "../../components/ui";
import { useHealthSync } from "../../health/HealthSyncContext";
import { findActiveEmergency, statusHeadline } from "../../lib/emergency";
import { doctorName, formatDateTime, formatReading, formatRelative, vitalLabel } from "../../lib/format";
import { useApiData } from "../../lib/useApiData";
import { colors, radius, space } from "../../theme";

const HOME_VITALS = ["HEART_RATE", "SPO2", "BLOOD_PRESSURE", "BLOOD_GLUCOSE", "STEPS", "SLEEP"];

const nextAppointment = (appointments) =>
    (appointments || [])
        .filter((a) => ["PENDING", "CONFIRMED"].includes(a.status) && new Date(a.appointmentDate) >= Date.now() - 60 * 60000)
        .sort((a, b) => new Date(a.appointmentDate) - new Date(b.appointmentDate))[0] || null;

const SosButton = ({ active }) => {
    const { t } = useTranslation("home");
    return (
        <Pressable
            onPress={() => router.push("/sos")}
            accessibilityRole="button"
            accessibilityLabel={active ? t("sos.activeLabel") : t("sos.label")}
            accessibilityHint={t("sos.hint")}
            style={({ pressed }) => [styles.sos, pressed && { opacity: 0.9 }]}
        >
            <Ionicons name="alert-circle" size={44} color={colors.surface} />
            <View style={{ flexShrink: 1 }}>
                <Text style={styles.sosTitle}>{active ? t("sos.activeTitle") : t("sos.title")}</Text>
                <Text style={styles.sosText}>{active ? t("sos.activeText") : t("sos.text")}</Text>
            </View>
        </Pressable>
    );
};

const appointmentStatusText = (t, appointment) => {
    const hospital = appointment.hospitalId?.hospitalName;
    const waiting = appointment.status === "PENDING";
    if (hospital) return t(waiting ? "appointment.hospitalWaiting" : "appointment.hospitalConfirmed", { hospital });
    return t(waiting ? "appointment.waiting" : "appointment.confirmed");
};

export default function Home() {
    const { t } = useTranslation("home");
    const { user } = useAuth();
    const { syncState, syncing, syncNow, prefs } = useHealthSync();

    const appointments = useApiData(endpoints.appointments);
    const summary = useApiData(() => endpoints.vitalsSummary(7));
    const alerts = useApiData(endpoints.vitalAlerts);
    const emergencies = useApiData(endpoints.myEmergencies, { intervalMs: 30000 });

    const refreshing = appointments.refreshing || summary.refreshing || alerts.refreshing;
    const onRefresh = useCallback(async () => {
        if (prefs?.syncEnabled) await syncNow();
        await Promise.all([appointments.refresh(), summary.refresh(), alerts.refresh(), emergencies.refresh()]);
    }, [prefs?.syncEnabled, syncNow, appointments, summary, alerts, emergencies]);

    const upcoming = nextAppointment(appointments.data);
    const active = findActiveEmergency(emergencies.data);
    const activeHeadline = active ? statusHeadline(active, t) : null;
    const openAlerts = (alerts.data || []).filter((a) => a.status === "OPEN").slice(0, 3);
    const byType = Object.fromEntries((summary.data || []).map((entry) => [entry.type, entry]));
    const firstName = user?.name ? user.name.split(" ")[0] : null;

    let syncText = t("vitals.syncOff");
    if (syncing) syncText = t("vitals.syncing");
    else if (prefs?.syncEnabled) syncText = t("vitals.lastSynced", { time: formatRelative(syncState?.lastSuccessAt) });

    return (
        <Screen refreshing={refreshing} onRefresh={onRefresh}>
            <Text style={styles.greeting} accessibilityRole="header">
                {firstName ? t("greetingName", { name: firstName }) : t("greeting")}
            </Text>

            <SosButton active={Boolean(active)} />
            {activeHeadline ? <Banner tone="warning" title={activeHeadline.title}>{activeHeadline.detail}</Banner> : null}

            {openAlerts.length > 0 && (
                <Card title={t("alerts.title")}>
                    {openAlerts.map((alert) => (
                        <Banner key={alert._id} tone={alert.severity === "CRITICAL" ? "danger" : "warning"} title={alert.message}>
                            {alert.severity === "CRITICAL"
                                ? t("alerts.critical")
                                : t("alerts.warning", { time: formatDateTime(alert.measuredAt) })}
                        </Banner>
                    ))}
                </Card>
            )}

            <Card
                title={t("appointment.title")}
                action={
                    <Button
                        title={t("appointment.all")}
                        variant="ghost"
                        onPress={() => router.push("/appointments")}
                        accessibilityLabel={t("appointment.allLabel")}
                    />
                }
            >
                {appointments.error ? <ErrorState error={appointments.error} onRetry={appointments.refresh} /> : null}
                {upcoming ? (
                    <View style={{ gap: space.xs }}>
                        <Text style={styles.strong}>{doctorName(upcoming.doctorId)}</Text>
                        <Muted>{upcoming.doctorId?.specialization}</Muted>
                        <Text style={styles.body}>{formatDateTime(upcoming.appointmentDate)}</Text>
                        <Muted>{appointmentStatusText(t, upcoming)}</Muted>
                    </View>
                ) : (
                    !appointments.loading && <Empty>{t("appointment.none")}</Empty>
                )}
            </Card>

            <Card
                title={t("vitals.title")}
                action={
                    <Button
                        title={t("vitals.details")}
                        variant="ghost"
                        onPress={() => router.push("/vitals")}
                        accessibilityLabel={t("vitals.detailsLabel")}
                    />
                }
            >
                {summary.error ? <ErrorState error={summary.error} onRetry={summary.refresh} /> : null}
                {HOME_VITALS.filter((type) => byType[type]?.latest).map((type) => (
                    <Row
                        key={type}
                        label={vitalLabel(type)}
                        value={formatReading(type, byType[type].latest, byType[type].unit)}
                    />
                ))}
                {!summary.loading && !HOME_VITALS.some((type) => byType[type]?.latest) && <Empty>{t("vitals.none")}</Empty>}
                <Muted>{syncText}</Muted>
            </Card>

            <Card title={t("care.title")}>
                <Row label={t("common:nav.appointments")} value={t("common:actions.open")} onPress={() => router.push("/appointments")} />
                <Row label={t("common:nav.prescriptions")} value={t("common:actions.open")} onPress={() => router.push("/prescriptions")} />
            </Card>
        </Screen>
    );
}

const styles = StyleSheet.create({
    greeting: { fontSize: 24, fontWeight: "800", color: colors.text },
    sos: {
        backgroundColor: colors.dangerStrong,
        borderRadius: radius.lg,
        minHeight: 96,
        padding: space.lg,
        flexDirection: "row",
        alignItems: "center",
        gap: space.lg,
    },
    sosTitle: { color: colors.surface, fontSize: 28, fontWeight: "900" },
    sosText: { color: colors.surface, fontSize: 15 },
    strong: { fontSize: 17, fontWeight: "700", color: colors.text },
    body: { fontSize: 16, color: colors.text },
});
