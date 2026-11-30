import { router } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";

import { endpoints } from "../../api";
import { Sparkline } from "../../components/Sparkline";
import { Banner, Button, Card, Empty, ErrorState, Muted, Row, Screen } from "../../components/ui";
import { availabilityText, providerName } from "../../health/healthText";
import { useHealthSync } from "../../health/HealthSyncContext";
import { localDayKey } from "../../health/mappers/common";
import { ALL_VITAL_TYPES } from "../../health/vitalTypes";
import { errorMessage } from "../../lib/errors";
import {
    formatDateTime,
    formatInteger,
    formatReading,
    formatRelative,
    formatWeekday,
    vitalLabel,
} from "../../lib/format";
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

const chartCaptionKey = (type) => {
    if (type === "STEPS" || type === "SLEEP") return "vitals.dailyTotal";
    if (type === "BLOOD_PRESSURE") return "vitals.dailySystolic";
    return "vitals.dailyAverage";
};

const SyncCard = () => {
    const { t } = useTranslation("health");
    const { prefs, provider, syncing, syncNow, syncState, lastResult, availability } = useHealthSync();
    const run = syncState?.lastRun;
    const perType = Object.entries(run?.perType || {}).filter(([, stats]) => stats.sent > 0 || stats.error);
    const totals = Object.entries(syncState?.totals || {}).filter(([, count]) => count > 0);

    if (!prefs?.syncEnabled || !provider) {
        return (
            <Card title={t("sync.title")}>
                <Muted>{availability?.available === false ? availabilityText(availability, t) : t("sync.setupBody")}</Muted>
                <Button title={t("sync.setup")} variant="secondary" onPress={() => router.push("/settings")} />
            </Card>
        );
    }

    let failedText = t("sync.someFailed");
    if (run?.errorStatus === 0) failedText = t("sync.offline");
    else if (run?.error) failedText = errorMessage({ message: run.error, code: run.errorCode, status: run.errorStatus }, t);

    return (
        <Card title={t("sync.syncedFrom", { provider: providerName(provider, t) })}>
            <Text style={styles.big} accessibilityLiveRegion="polite">
                {syncing ? t("sync.syncingNow") : t("sync.lastSynced", { time: formatRelative(syncState?.lastSuccessAt) })}
            </Text>
            {run && !run.ok && !syncing ? (
                <Banner tone="warning" title={t("sync.failedTitle")}>
                    {failedText}
                </Banner>
            ) : null}
            {run && !run.complete && run.ok ? <Muted>{t("sync.catchingUp")}</Muted> : null}
            {lastResult?.skipped === "no-permission" ? <Banner tone="warning">{t("sync.noPermission")}</Banner> : null}

            <Button title={t("sync.syncNow")} onPress={syncNow} loading={syncing} accessibilityHint={t("sync.syncNowHint")} />

            {perType.length > 0 ? (
                <View>
                    <Text style={styles.subhead}>{t("sync.lastRun", { time: formatDateTime(run.at) })}</Text>
                    {perType.map(([type, stats]) => (
                        <Row
                            key={type}
                            label={vitalLabel(type)}
                            value={stats.error ? t("sync.couldntRead") : t("sync.newCount", { count: stats.accepted })}
                        />
                    ))}
                </View>
            ) : null}
            {totals.length > 0 ? (
                <View>
                    <Text style={styles.subhead}>{t("sync.sentSoFar")}</Text>
                    {totals.map(([type, count]) => (
                        <Row key={type} label={vitalLabel(type)} value={formatInteger(count)} />
                    ))}
                </View>
            ) : null}
        </Card>
    );
};

export default function Vitals() {
    const { t } = useTranslation("health");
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

            <Muted>{t("common:disclaimer.medical")}</Muted>

            {recentAlerts.length > 0 ? (
                <Card title={t("vitals.alertsTitle")}>
                    {recentAlerts.map((alert) => (
                        <Banner key={alert._id} tone={alert.severity === "CRITICAL" ? "danger" : "warning"} title={alert.message}>
                            {t(alert.status === "ACKNOWLEDGED" ? "vitals.alertReviewed" : "vitals.alertNotReviewed", {
                                time: formatDateTime(alert.measuredAt),
                            })}
                        </Banner>
                    ))}
                </Card>
            ) : null}

            {summary.error ? <ErrorState error={summary.error} onRetry={summary.refresh} /> : null}
            {!summary.loading && types.length === 0 ? <Empty>{t("vitals.noReadings", { count: DAYS })}</Empty> : null}

            {types.map((type) => {
                const entry = byType[type];
                const daily = Object.fromEntries((entry.days || []).map((day) => [day.date, day]));
                const points = days.map((date) => ({
                    label: formatWeekday(date, "long"),
                    short: formatWeekday(date, "narrow"),
                    value: dayValue(type, daily[localDayKey(date)]),
                }));
                const sourceKind = entry.latest?.source?.kind;
                const source = sourceKind ? t(`vitals.source.${sourceKind}`, { defaultValue: "" }) : "";

                return (
                    <Card key={type} title={vitalLabel(type)}>
                        <Text style={styles.big}>{formatReading(type, entry.latest, entry.unit)}</Text>
                        {entry.latest ? (
                            <Muted>
                                {source
                                    ? t("vitals.measuredWithSource", { time: formatDateTime(entry.latest.measuredAt), source })
                                    : formatDateTime(entry.latest.measuredAt)}
                            </Muted>
                        ) : null}
                        <Sparkline points={points} unit={entry.unit} />
                        <Muted style={{ fontSize: 13 }}>{t(chartCaptionKey(type), { count: DAYS })}</Muted>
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
