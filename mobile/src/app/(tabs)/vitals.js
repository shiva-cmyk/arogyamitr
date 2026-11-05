import { router } from "expo-router";
import { useCallback } from "react";
import { StyleSheet, Text, View } from "react-native";

import { endpoints } from "../../api";
import { Sparkline } from "../../components/Sparkline";
import { Banner, Button, Card, Empty, ErrorState, Muted, Row, Screen } from "../../components/ui";
import { useHealthSync } from "../../health/HealthSyncContext";
import { localDayKey } from "../../health/mappers/common";
import { ALL_VITAL_TYPES, VITAL_TYPES } from "../../health/vitalTypes";
import { formatDateTime, formatReading, formatRelative, humanize } from "../../lib/format";
import { useApiData } from "../../lib/useApiData";
import { colors, space } from "../../theme";

const DAYS = 7;

// Daily value used for the 7-day chart.
const dayValue = (type, day) => {
    if (!day) return undefined;
    if (type === "BLOOD_PRESSURE") return day.systolicAvg;
    if (type === "STEPS" || type === "SLEEP") return day.total;
    return day.avg;
};

const lastDays = () => {
    const days = [];
    for (let i = DAYS - 1; i >= 0; i -= 1) {
        const date = new Date();
        date.setDate(date.getDate() - i);
        days.push(date);
    }
    return days;
};

const SOURCE_TEXT = {
    WEARABLE: "from a wearable (not clinical grade)",
    CLINICAL_DEVICE: "from a home device",
    MANUAL: "entered by hand",
    LAB: "from a lab",
};

const SyncCard = () => {
    const { prefs, provider, syncing, syncNow, syncState, lastResult, availability } = useHealthSync();
    const run = syncState?.lastRun;
    const perType = Object.entries(run?.perType || {}).filter(([, stats]) => stats.sent > 0 || stats.error);
    const totals = Object.entries(syncState?.totals || {}).filter(([, count]) => count > 0);

    if (!prefs?.syncEnabled || !provider) {
        return (
            <Card title="Watch sync">
                <Muted>
                    {availability?.available === false
                        ? availability.reason
                        : "Connect Health Connect (Android) or Apple Health (iPhone) to send your watch readings to your doctor automatically."}
                </Muted>
                <Button title="Set up in Settings" variant="secondary" onPress={() => router.push("/settings")} />
            </Card>
        );
    }

    return (
        <Card title={`Synced from ${provider.label}`}>
            <Text style={styles.big} accessibilityLiveRegion="polite">
                {syncing ? "Syncing now…" : `Last synced ${formatRelative(syncState?.lastSuccessAt)}`}
            </Text>
            {run && !run.ok && !syncing ? (
                <Banner tone="warning" title="The last sync didn't finish">
                    {run.errorStatus === 0
                        ? "You seem to be offline. We'll try again automatically."
                        : run.error || "Some readings couldn't be read. Check permissions in Settings."}
                </Banner>
            ) : null}
            {run && !run.complete && run.ok ? <Muted>Still catching up on older readings; this continues in the background.</Muted> : null}
            {lastResult?.skipped === "no-permission" ? (
                <Banner tone="warning">No health data is shared with Arogya Mitra. Allow it in Settings.</Banner>
            ) : null}

            <Button title="Sync now" onPress={syncNow} loading={syncing} accessibilityHint="Sends new readings from your watch to Arogya Mitra" />

            {perType.length > 0 ? (
                <View>
                    <Text style={styles.subhead}>Last sync ({formatDateTime(run.at)})</Text>
                    {perType.map(([type, stats]) => (
                        <Row
                            key={type}
                            label={VITAL_TYPES[type]?.label || humanize(type)}
                            value={stats.error ? "Couldn't read" : `${stats.accepted} new`}
                        />
                    ))}
                </View>
            ) : null}
            {totals.length > 0 ? (
                <View>
                    <Text style={styles.subhead}>Sent from this phone so far</Text>
                    {totals.map(([type, count]) => (
                        <Row key={type} label={VITAL_TYPES[type]?.label || humanize(type)} value={count.toLocaleString("en-IN")} />
                    ))}
                </View>
            ) : null}
        </Card>
    );
};

export default function Vitals() {
    const { prefs, syncNow } = useHealthSync();
    const summary = useApiData(() => endpoints.vitalsSummary(DAYS));
    const alerts = useApiData(endpoints.vitalAlerts);

    const onRefresh = useCallback(async () => {
        if (prefs?.syncEnabled) await syncNow();
        await Promise.all([summary.refresh(), alerts.refresh()]);
    }, [prefs?.syncEnabled, syncNow, summary, alerts]);

    const days = lastDays();
    const byType = Object.fromEntries((summary.data || []).map((entry) => [entry.type, entry]));
    const types = ALL_VITAL_TYPES.filter((type) => byType[type]);
    const recentAlerts = (alerts.data || []).slice(0, 5);

    return (
        <Screen refreshing={summary.refreshing} onRefresh={onRefresh}>
            <SyncCard />

            <Muted>
                Readings from watches and home devices help your doctor see trends. They are not a diagnosis. If you feel
                unwell, call 108 / 112 or use SOS.
            </Muted>

            {recentAlerts.length > 0 ? (
                <Card title="Alerts">
                    {recentAlerts.map((alert) => (
                        <Banner key={alert._id} tone={alert.severity === "CRITICAL" ? "danger" : "warning"} title={alert.message}>
                            {`${formatDateTime(alert.measuredAt)} · ${alert.status === "ACKNOWLEDGED" ? "Reviewed by your doctor" : "Not yet reviewed"}`}
                        </Banner>
                    ))}
                </Card>
            ) : null}

            {summary.error ? <ErrorState error={summary.error} onRetry={summary.refresh} /> : null}
            {!summary.loading && types.length === 0 ? <Empty>No readings in the last {DAYS} days.</Empty> : null}

            {types.map((type) => {
                const entry = byType[type];
                const daily = Object.fromEntries((entry.days || []).map((day) => [day.date, day]));
                const points = days.map((date) => ({
                    label: date.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" }),
                    short: date.toLocaleDateString("en-IN", { weekday: "narrow" }),
                    value: dayValue(type, daily[localDayKey(date)]),
                }));

                return (
                    <Card key={type} title={VITAL_TYPES[type].label}>
                        <Text style={styles.big}>{formatReading(type, entry.latest, entry.unit)}</Text>
                        {entry.latest ? (
                            <Muted>
                                {formatDateTime(entry.latest.measuredAt)}
                                {entry.latest.source?.kind ? ` · ${SOURCE_TEXT[entry.latest.source.kind] || ""}` : ""}
                            </Muted>
                        ) : null}
                        <Sparkline points={points} unit={entry.unit} />
                        <Muted style={{ fontSize: 13 }}>
                            {type === "STEPS" || type === "SLEEP" ? "Daily total" : type === "BLOOD_PRESSURE" ? "Daily average systolic" : "Daily average"} · last {DAYS} days
                        </Muted>
                    </Card>
                );
            })}
        </Screen>
    );
}

const styles = StyleSheet.create({
    big: { fontSize: 22, fontWeight: "800", color: colors.text },
    subhead: { fontSize: 14, fontWeight: "700", color: colors.muted, marginTop: space.sm },
});
