import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useCallback } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { endpoints } from "../../api";
import { useAuth } from "../../auth/AuthContext";
import { Banner, Button, Card, Empty, ErrorState, Muted, Row, Screen } from "../../components/ui";
import { useHealthSync } from "../../health/HealthSyncContext";
import { VITAL_TYPES } from "../../health/vitalTypes";
import { findActiveEmergency, statusHeadline } from "../../lib/emergency";
import { doctorName, formatDateTime, formatReading, formatRelative } from "../../lib/format";
import { useApiData } from "../../lib/useApiData";
import { colors, radius, space } from "../../theme";

const HOME_VITALS = ["HEART_RATE", "SPO2", "BLOOD_PRESSURE", "BLOOD_GLUCOSE", "STEPS", "SLEEP"];

const nextAppointment = (appointments) =>
    (appointments || [])
        .filter((a) => ["PENDING", "CONFIRMED"].includes(a.status) && new Date(a.appointmentDate) >= Date.now() - 60 * 60000)
        .sort((a, b) => new Date(a.appointmentDate) - new Date(b.appointmentDate))[0] || null;

const SosButton = ({ active }) => (
    <Pressable
        onPress={() => router.push("/sos")}
        accessibilityRole="button"
        accessibilityLabel={active ? "Open your active emergency" : "SOS. Get an ambulance from the nearest hospital"}
        accessibilityHint="Opens the emergency screen"
        style={({ pressed }) => [styles.sos, pressed && { opacity: 0.9 }]}
    >
        <Ionicons name="alert-circle" size={44} color={colors.surface} />
        <View style={{ flexShrink: 1 }}>
            <Text style={styles.sosTitle}>{active ? "Emergency in progress" : "SOS"}</Text>
            <Text style={styles.sosText}>{active ? "Tap to see live updates" : "Get an ambulance. Calls 108 / 112 too."}</Text>
        </View>
    </Pressable>
);

export default function Home() {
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
    const openAlerts = (alerts.data || []).filter((a) => a.status === "OPEN").slice(0, 3);
    const byType = Object.fromEntries((summary.data || []).map((entry) => [entry.type, entry]));

    return (
        <Screen refreshing={refreshing} onRefresh={onRefresh}>
            <Text style={styles.greeting} accessibilityRole="header">
                Namaste{user?.name ? `, ${user.name.split(" ")[0]}` : ""}
            </Text>

            <SosButton active={Boolean(active)} />
            {active ? <Banner tone="warning" title={statusHeadline(active).title}>{statusHeadline(active).detail}</Banner> : null}

            {openAlerts.length > 0 && (
                <Card title="Health alerts">
                    {openAlerts.map((alert) => (
                        <Banner key={alert._id} tone={alert.severity === "CRITICAL" ? "danger" : "warning"} title={alert.message}>
                            {alert.severity === "CRITICAL"
                                ? "If you feel unwell, call 108 / 112 or use SOS now."
                                : `Measured ${formatDateTime(alert.measuredAt)}. Please re-check.`}
                        </Banner>
                    ))}
                </Card>
            )}

            <Card
                title="Next appointment"
                action={<Button title="All" variant="ghost" onPress={() => router.push("/appointments")} accessibilityLabel="See all appointments" />}
            >
                {appointments.error ? <ErrorState error={appointments.error} onRetry={appointments.refresh} /> : null}
                {upcoming ? (
                    <View style={{ gap: space.xs }}>
                        <Text style={styles.strong}>{doctorName(upcoming.doctorId)}</Text>
                        <Muted>{upcoming.doctorId?.specialization}</Muted>
                        <Text style={styles.body}>{formatDateTime(upcoming.appointmentDate)}</Text>
                        <Muted>
                            {upcoming.hospitalId?.hospitalName || ""}
                            {upcoming.status === "PENDING" ? " · waiting for confirmation" : " · confirmed"}
                        </Muted>
                    </View>
                ) : (
                    !appointments.loading && <Empty>No upcoming appointments.</Empty>
                )}
            </Card>

            <Card
                title="Latest vitals"
                action={<Button title="Details" variant="ghost" onPress={() => router.push("/vitals")} accessibilityLabel="See vitals details" />}
            >
                {summary.error ? <ErrorState error={summary.error} onRetry={summary.refresh} /> : null}
                {HOME_VITALS.filter((type) => byType[type]?.latest).map((type) => (
                    <Row
                        key={type}
                        label={VITAL_TYPES[type].label}
                        value={formatReading(type, byType[type].latest, byType[type].unit)}
                    />
                ))}
                {!summary.loading && !HOME_VITALS.some((type) => byType[type]?.latest) && (
                    <Empty>No readings yet. Connect your watch in Settings to sync automatically.</Empty>
                )}
                <Muted>
                    {syncing
                        ? "Syncing from your watch…"
                        : prefs?.syncEnabled
                            ? `Last synced ${formatRelative(syncState?.lastSuccessAt)}`
                            : "Watch sync is off."}
                </Muted>
            </Card>

            <Card title="My care">
                <Row label="Appointments" value="Open" onPress={() => router.push("/appointments")} />
                <Row label="Prescriptions" value="Open" onPress={() => router.push("/prescriptions")} />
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
