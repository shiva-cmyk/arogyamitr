import { useState } from "react";
import { Activity, TestTube } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { activeLocale, formatDateTime, formatNumber } from "../../lib/format";
import { severityLabel } from "../../lib/labels";
import { Badge, Button, EmptyState, QueryState, Tabs } from "../../components/ui";
import { TrendChart } from "../../components/TrendChart";
import { vitalLabel } from "../../lib/vitals";

// Translation keys for where a reading came from.
const SOURCE_KEYS = {
    WEARABLE: "monitoring.source.WEARABLE",
    CLINICAL_DEVICE: "monitoring.source.CLINICAL_DEVICE",
    MANUAL: "monitoring.source.MANUAL",
    LAB: "monitoring.source.LAB",
};

const sourceText = (source, t) => (SOURCE_KEYS[source] ? t(SOURCE_KEYS[source]) : source);

const listFormat = (type) => new Intl.ListFormat(activeLocale(), { style: "long", type });

const toPoints = (summary, t) =>
    summary.days.map((day) => ({
        date: day.date,
        values:
            summary.type === "BLOOD_PRESSURE"
                ? [day.systolicAvg, day.diastolicAvg]
                : [day.total ?? day.avg],
        note: t("monitoring.readingsNote", {
            count: day.count,
            sources: listFormat("conjunction").format((day.sources || []).map((s) => sourceText(s, t))),
        }),
    }));

// "< 90 or > 120 → Warning", built from whole-sentence keys.
const ruleText = (rule, t) => {
    const parts = [];
    if (rule.min != null) parts.push(t("monitoring.rule.below", { value: rule.min }));
    if (rule.max != null) {
        parts.push(
            rule.type === "BLOOD_PRESSURE"
                ? t("monitoring.rule.systolicAtLeast", { value: rule.max })
                : t("monitoring.rule.above", { value: rule.max })
        );
    }
    if (rule.diastolicMax != null) parts.push(t("monitoring.rule.diastolicAtLeast", { value: rule.diastolicMax }));
    return t("monitoring.rule.summary", {
        conditions: listFormat("disjunction").format(parts),
        severity: severityLabel(rule.severity),
    });
};

// Per-patient alert thresholds; empty fields reset a type to the defaults.
const ThresholdEditor = ({ patientId }) => {
    const { t } = useTranslation("doctor");
    const queryClient = useQueryClient();
    const key = ["doctor", "vital-rules", patientId];
    const rules = useQuery({ queryKey: key, queryFn: () => api(`/doctors/patients/${patientId}/vital-rules`) });
    const [editing, setEditing] = useState(null);

    const save = useMutation({
        mutationFn: (rule) =>
            api(`/doctors/patients/${patientId}/vital-rules`, { method: "PUT", body: { rules: [rule] } }),
        onSuccess: (data) => {
            queryClient.setQueryData(key, data);
            setEditing(null);
        },
    });

    const num = (value) => (value === "" || value == null ? undefined : Number(value));

    return (
        <QueryState query={rules}>
            {(items) => (
                <div className="stack-sm">
                    <strong>{t("monitoring.thresholdsTitle")}</strong>
                    <span className="subtle">{t("monitoring.thresholdsDescription")}</span>
                    <ul className="stack-sm" style={{ listStyle: "none", padding: 0, margin: 0 }}>
                        {items.map((item) => (
                            <li key={item.type} className="list-item" style={{ flexWrap: "wrap" }}>
                                <div className="stack-sm" style={{ gap: 2 }}>
                                    <span>
                                        <strong>{vitalLabel(item.type)}</strong>{" "}
                                        <Badge tone={item.source === "DOCTOR" ? "brand" : undefined}>
                                            {item.source === "DOCTOR" ? t("monitoring.yourRule") : t("monitoring.defaultRule")}
                                        </Badge>
                                    </span>
                                    {item.rules.map((rule, i) => (
                                        <span key={i} className="subtle">{ruleText({ ...rule, type: item.type }, t)}</span>
                                    ))}
                                </div>

                                {editing?.type === item.type ? (
                                    <form
                                        className="row"
                                        onSubmit={(e) => {
                                            e.preventDefault();
                                            save.mutate({
                                                type: item.type,
                                                min: num(editing.min),
                                                max: num(editing.max),
                                                diastolicMax: num(editing.diastolicMax),
                                                severity: editing.severity,
                                            });
                                        }}
                                    >
                                        {item.type !== "BLOOD_PRESSURE" && (
                                            <input className="input" style={{ width: 90 }} placeholder={t("monitoring.minPlaceholder")}
                                                aria-label={t("monitoring.minimum")}
                                                inputMode="decimal" value={editing.min ?? ""}
                                                onChange={(e) => setEditing({ ...editing, min: e.target.value })} />
                                        )}
                                        <input className="input" style={{ width: 110 }}
                                            placeholder={
                                                item.type === "BLOOD_PRESSURE"
                                                    ? t("monitoring.systolicPlaceholder")
                                                    : t("monitoring.maxPlaceholder")
                                            }
                                            aria-label={t("monitoring.maximum")} inputMode="decimal" value={editing.max ?? ""}
                                            onChange={(e) => setEditing({ ...editing, max: e.target.value })} />
                                        {item.type === "BLOOD_PRESSURE" && (
                                            <input className="input" style={{ width: 110 }} placeholder={t("monitoring.diastolicPlaceholder")}
                                                aria-label={t("monitoring.diastolicMaximum")} inputMode="decimal" value={editing.diastolicMax ?? ""}
                                                onChange={(e) => setEditing({ ...editing, diastolicMax: e.target.value })} />
                                        )}
                                        <select className="select" style={{ width: 130 }} aria-label={t("monitoring.severity")} value={editing.severity}
                                            onChange={(e) => setEditing({ ...editing, severity: e.target.value })}>
                                            <option value="WARNING">{severityLabel("WARNING")}</option>
                                            <option value="CRITICAL">{severityLabel("CRITICAL")}</option>
                                        </select>
                                        <Button size="sm" type="submit" loading={save.isPending}>{t("common:actions.save")}</Button>
                                        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>{t("common:actions.cancel")}</Button>
                                        {save.isError && <span className="error">{save.error.message}</span>}
                                    </form>
                                ) : (
                                    <Button size="sm" variant="secondary" onClick={() => {
                                        const current = item.source === "DOCTOR" ? item.rules[0] : {};
                                        setEditing({ type: item.type, severity: current.severity || "WARNING", min: current.min, max: current.max, diastolicMax: current.diastolicMax });
                                    }}>
                                        {t("monitoring.setLimits")}
                                    </Button>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </QueryState>
    );
};

export const PatientVitals = ({ patientId }) => {
    const { t } = useTranslation("doctor");
    const [days, setDays] = useState("30");
    const summary = useQuery({
        queryKey: ["doctor", "vitals", patientId, days],
        queryFn: () => api(`/doctors/patients/${patientId}/vitals/summary?days=${days}`),
        retry: (count, error) => error.status !== 403 && count < 2,
    });

    return (
        <div className="stack">
            <Tabs
                label={t("monitoring.timeRange")}
                value={days}
                onChange={setDays}
                tabs={["7", "30", "90"].map((value) => ({
                    value,
                    label: t("monitoring.days", { count: Number(value) }),
                }))}
            />
            <QueryState
                query={summary}
                isEmpty={(data) => !data.some((s) => s.days.length)}
                empty={<EmptyState icon={Activity} title={t("monitoring.noVitals")} />}
            >
                {(series) => (
                    <div className="grid-2">
                        {series.filter((s) => s.days.length).map((s) => (
                            <div key={s.type} className="card card-tight">
                                <TrendChart
                                    title={t(
                                        ["STEPS", "SLEEP"].includes(s.type)
                                            ? "monitoring.chartTitleTotal"
                                            : "monitoring.chartTitleAverage",
                                        { label: vitalLabel(s.type) }
                                    )}
                                    unit={s.unit}
                                    points={toPoints(s, t)}
                                    series={
                                        s.type === "BLOOD_PRESSURE"
                                            ? [{ label: t("monitoring.systolic") }, { label: t("monitoring.diastolic") }]
                                            : undefined
                                    }
                                />
                                {s.latest && (
                                    <span className="subtle">
                                        {t("monitoring.latest", {
                                            date: formatDateTime(s.latest.measuredAt),
                                            source: s.latest.source?.kind ? sourceText(s.latest.source.kind, t) : "—",
                                        })}
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </QueryState>
            <ThresholdEditor patientId={patientId} />
            <p className="disclaimer">{t("monitoring.wearableDisclaimer")}</p>
        </div>
    );
};

export const LabTrends = ({ trends }) => {
    const { t } = useTranslation("doctor");

    return trends?.length ? (
        <div className="grid-2">
            {trends.map((trend) => (
                <div key={trend.code} className="card card-tight">
                    <TrendChart
                        title={
                            trend.change !== null
                                ? t("monitoring.trendTitleChange", {
                                      name: trend.displayName,
                                      change: formatNumber(trend.change, { signDisplay: "exceptZero" }),
                                  })
                                : trend.displayName
                        }
                        unit={trend.latest.unit || ""}
                        points={trend.points.map((p) => ({
                            date: p.date,
                            values: [p.value],
                            note: p.confirmed
                                ? t("monitoring.trendNoteConfirmed", { title: p.reportTitle })
                                : p.reportTitle,
                        }))}
                        band={{ min: trend.latest.referenceMin, max: trend.latest.referenceMax }}
                    />
                </div>
            ))}
        </div>
    ) : (
        <EmptyState icon={TestTube} title={t("monitoring.noLabTrends")} description={t("monitoring.noLabTrendsDescription")} />
    );
};
