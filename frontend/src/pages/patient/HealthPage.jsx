import { useState } from "react";
import { Activity, AlertTriangle, Plus, TestTube } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDateTime, formatNumber, humanize } from "../../lib/format";
import {
    Alert,
    Badge,
    Button,
    Card,
    EmptyState,
    MedicalDisclaimer,
    Modal,
    PageHeader,
    QueryState,
    Select,
    Tabs,
    TextField,
} from "../../components/ui";
import { TrendChart } from "../../components/TrendChart";
import { vitalAlertText, vitalLabel } from "../../lib/vitals";
import { RequireProfile } from "./PatientComponents";
import { dailyChartTitle } from "./careData";
import { ConnectDevicesSection, OAuthReturnNotice } from "./devices/ConnectDevicesSection";

// Reading sources; display text in care.json under `health.source.*`.
const SOURCES = ["WEARABLE", "CLINICAL_DEVICE", "MANUAL", "LAB"];

// Lab result flags; display text in care.json under `health.flag.*`.
const FLAGS = ["HIGH", "LOW", "WITHIN_RANGE"];

const MANUAL_TYPES = ["BLOOD_PRESSURE", "HEART_RATE", "SPO2", "TEMPERATURE", "BLOOD_GLUCOSE", "WEIGHT"];
const UNITS = { HEART_RATE: "bpm", SPO2: "%", TEMPERATURE: "°C", BLOOD_GLUCOSE: "mg/dL", WEIGHT: "kg" };

const latestText = (summary) => {
    const l = summary.latest;
    if (!l) return "—";
    return summary.type === "BLOOD_PRESSURE" ? `${l.systolic}/${l.diastolic}` : `${l.value}`;
};

const toPoints = (summary, t) =>
    summary.days.map((day) => ({
        date: day.date,
        values:
            summary.type === "BLOOD_PRESSURE"
                ? [day.systolicAvg, day.diastolicAvg]
                : [day.total ?? day.avg],
        note: t("health.readingCount", { count: day.count }),
    }));

const AddReadingDialog = ({ onClose }) => {
    const { t } = useTranslation("care");
    const queryClient = useQueryClient();
    const [type, setType] = useState("BLOOD_PRESSURE");
    const [form, setForm] = useState({ value: "", systolic: "", diastolic: "" });
    const [result, setResult] = useState(null);

    const save = useMutation({
        mutationFn: () => {
            const reading = {
                type,
                measuredAt: new Date().toISOString(),
                source: { kind: "MANUAL" },
                ...(type === "BLOOD_PRESSURE"
                    ? { systolic: Number(form.systolic), diastolic: Number(form.diastolic) }
                    : { value: Number(form.value) }),
            };
            return api("/vitals/batch", { method: "POST", body: { readings: [reading] } });
        },
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: ["patient", "vitals"] });
            setResult(data);
            if (data.accepted && !data.alerts.length) onClose();
        },
    });

    const rejected = result?.rejected?.[0]?.reason;
    const alert = result?.alerts?.[0];

    return (
        <Modal
            title={t("health.add.title")}
            onClose={onClose}
            footer={
                alert ? (
                    <Button onClick={onClose}>{t("health.add.ok")}</Button>
                ) : (
                    <>
                        <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                        <Button loading={save.isPending} onClick={() => save.mutate()}>{t("health.add.save")}</Button>
                    </>
                )
            }
        >
            {alert ? (
                <Alert tone="danger" icon={AlertTriangle} title={vitalAlertText(alert)}>
                    {alert.severity === "CRITICAL" ? (
                        <Trans
                            t={t}
                            i18nKey="health.add.criticalAdvice"
                            components={{ call108: <a href="tel:108" />, call112: <a href="tel:112" /> }}
                        />
                    ) : (
                        t("health.add.warningAdvice")
                    )}
                </Alert>
            ) : (
                <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
                    <Select
                        label={t("health.add.measurement")}
                        value={type}
                        onChange={(e) => setType(e.target.value)}
                        options={MANUAL_TYPES.map((value) => ({ value, label: vitalLabel(value) }))}
                    />
                    {type === "BLOOD_PRESSURE" ? (
                        <div className="grid-2">
                            <TextField label={t("health.add.systolic")} inputMode="numeric" value={form.systolic}
                                onChange={(e) => setForm({ ...form, systolic: e.target.value })} />
                            <TextField label={t("health.add.diastolic")} inputMode="numeric" value={form.diastolic}
                                onChange={(e) => setForm({ ...form, diastolic: e.target.value })} />
                        </div>
                    ) : (
                        <TextField label={t("health.add.value", { unit: UNITS[type] })} inputMode="decimal" value={form.value}
                            onChange={(e) => setForm({ ...form, value: e.target.value })} />
                    )}
                    {rejected && <p className="error" role="alert">{rejected}</p>}
                    {save.isError && <p className="error" role="alert">{save.error.message}</p>}
                </form>
            )}
        </Modal>
    );
};

const VitalsSection = () => {
    const { t } = useTranslation("care");
    const [days, setDays] = useState("30");
    const [adding, setAdding] = useState(false);

    const summary = useQuery({
        queryKey: ["patient", "vitals", "summary", days],
        queryFn: () => api(`/vitals/summary?days=${days}`),
    });

    const alerts = useQuery({
        queryKey: ["patient", "vitals", "alerts"],
        queryFn: () => api("/vitals/alerts?status=OPEN"),
    });

    return (
        <div className="stack">
            <OAuthReturnNotice />
            {alerts.data?.length > 0 && (
                <Alert tone="danger" icon={AlertTriangle} title={t("health.alertsTitle")}>
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {alerts.data.slice(0, 5).map((a) => (
                            <li key={a._id}>
                                {t("health.alertItem", { message: vitalAlertText(a), time: formatDateTime(a.measuredAt) })}
                            </li>
                        ))}
                    </ul>
                </Alert>
            )}

            <div className="row-between">
                <Tabs
                    label={t("health.timeRange")}
                    value={days}
                    onChange={setDays}
                    tabs={["7", "30", "90"].map((value) => ({ value, label: t("days", { count: Number(value) }) }))}
                />
                <Button size="sm" onClick={() => setAdding(true)}>
                    <Plus size={16} aria-hidden /> {t("health.addReading")}
                </Button>
            </div>

            <QueryState
                query={summary}
                empty={
                    <EmptyState
                        icon={Activity}
                        title={t("health.emptyVitalsTitle")}
                        description={t("health.emptyVitalsText")}
                    />
                }
            >
                {(series) => (
                    <div className="grid-2">
                        {series.filter((s) => s.days.length > 0).map((s) => (
                            <Card key={s.type} tight>
                                <div className="stack-sm">
                                    <div className="row-between">
                                        <span className="stat">
                                            <span className="stat-value">{latestText(s)} <span className="subtle">{s.unit}</span></span>
                                            <span className="stat-label">
                                                {t("health.latestAt", { time: formatDateTime(s.latest?.measuredAt) })}
                                            </span>
                                        </span>
                                        {s.latest?.source && (
                                            <Badge>
                                                {SOURCES.includes(s.latest.source.kind)
                                                    ? t(`health.source.${s.latest.source.kind}`)
                                                    : humanize(s.latest.source.kind)}
                                            </Badge>
                                        )}
                                    </div>
                                    <TrendChart
                                        title={dailyChartTitle(t, s.type)}
                                        unit={s.unit}
                                        points={toPoints(s, t)}
                                        series={
                                            s.type === "BLOOD_PRESSURE"
                                                ? [{ label: t("health.systolic") }, { label: t("health.diastolic") }]
                                                : undefined
                                        }
                                    />
                                </div>
                            </Card>
                        ))}
                    </div>
                )}
            </QueryState>

            <ConnectDevicesSection onManualEntry={() => setAdding(true)} />

            {adding && <AddReadingDialog onClose={() => setAdding(false)} />}
        </div>
    );
};

const LabTrendsSection = () => {
    const { t } = useTranslation("care");
    const trends = useQuery({
        queryKey: ["patient", "trends"],
        queryFn: () => api("/reports/trends"),
    });

    return (
        <QueryState
            query={trends}
            empty={
                <EmptyState
                    icon={TestTube}
                    title={t("health.emptyLabsTitle")}
                    description={t("health.emptyLabsText")}
                />
            }
        >
            {(items) => (
                <div className="grid-2">
                    {items.map((trend) => {
                        const latest = trend.latest;
                        return (
                            <Card key={trend.code} tight>
                                <div className="stack-sm">
                                    <div className="row-between">
                                        <span className="stat">
                                            <span className="stat-value">{latest.value} <span className="subtle">{latest.unit}</span></span>
                                            <span className="stat-label">
                                                {trend.change !== null
                                                    ? t("health.resultCountWithChange", {
                                                          count: trend.points.length,
                                                          change: formatNumber(trend.change, { signDisplay: "exceptZero" }),
                                                      })
                                                    : t("health.resultCount", { count: trend.points.length })}
                                            </span>
                                        </span>
                                        <Badge tone={latest.flag === "WITHIN_RANGE" ? "success" : latest.flag === "NOT_EVALUATED" ? undefined : "danger"}>
                                            {t(`health.flag.${FLAGS.includes(latest.flag) ? latest.flag : "NOT_COMPARED"}`)}
                                        </Badge>
                                    </div>
                                    <TrendChart
                                        title={trend.displayName}
                                        unit={latest.unit || ""}
                                        points={trend.points.map((p) => ({ date: p.date, values: [p.value], note: p.reportTitle }))}
                                        band={{ min: latest.referenceMin, max: latest.referenceMax }}
                                    />
                                </div>
                            </Card>
                        );
                    })}
                </div>
            )}
        </QueryState>
    );
};

export const HealthPage = () => {
    const { t } = useTranslation("care");
    const [tab, setTab] = useState("vitals");

    return (
        <div className="stack">
            <PageHeader title={t("health.title")} description={t("health.description")} />
            <RequireProfile what="health">
                <Tabs
                    label={t("health.tabsLabel")}
                    value={tab}
                    onChange={setTab}
                    tabs={[
                        { value: "vitals", label: t("health.tabVitals") },
                        { value: "labs", label: t("health.tabLabs") },
                    ]}
                />
                {tab === "vitals" ? <VitalsSection /> : <LabTrendsSection />}
            </RequireProfile>
            <MedicalDisclaimer />
        </div>
    );
};
