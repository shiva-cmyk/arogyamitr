import { useState } from "react";
import { Activity, AlertTriangle, Plus, TestTube } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { formatDateTime, humanize } from "../../lib/format";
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
import { VITAL_LABELS } from "../../lib/vitals";
import { RequireProfile } from "./PatientComponents";

const SOURCE_TEXT = {
    WEARABLE: "Smartwatch / wearable (not clinical grade)",
    CLINICAL_DEVICE: "Medical device",
    MANUAL: "Entered by you",
    LAB: "Lab",
};

const MANUAL_TYPES = ["BLOOD_PRESSURE", "HEART_RATE", "SPO2", "TEMPERATURE", "BLOOD_GLUCOSE", "WEIGHT"];
const UNITS = { HEART_RATE: "bpm", SPO2: "%", TEMPERATURE: "°C", BLOOD_GLUCOSE: "mg/dL", WEIGHT: "kg" };

const latestText = (summary) => {
    const l = summary.latest;
    if (!l) return "—";
    return summary.type === "BLOOD_PRESSURE" ? `${l.systolic}/${l.diastolic}` : `${l.value}`;
};

const toPoints = (summary) =>
    summary.days.map((day) => ({
        date: day.date,
        values:
            summary.type === "BLOOD_PRESSURE"
                ? [day.systolicAvg, day.diastolicAvg]
                : [day.total ?? day.avg],
        note: `${day.count} reading${day.count === 1 ? "" : "s"}`,
    }));

const AddReadingDialog = ({ onClose }) => {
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
            title="Add a reading"
            onClose={onClose}
            footer={
                alert ? (
                    <Button onClick={onClose}>OK</Button>
                ) : (
                    <>
                        <Button variant="secondary" onClick={onClose}>Cancel</Button>
                        <Button loading={save.isPending} onClick={() => save.mutate()}>Save reading</Button>
                    </>
                )
            }
        >
            {alert ? (
                <Alert tone="danger" icon={AlertTriangle} title={alert.message}>
                    {alert.severity === "CRITICAL" ? (
                        <>
                            If you feel unwell, call <a href="tel:108">108</a> or <a href="tel:112">112</a>{" "}
                            now. Doctors you share vitals with have been alerted.
                        </>
                    ) : (
                        "Re-check the reading after resting for 5 minutes. Doctors you share vitals with can see it."
                    )}
                </Alert>
            ) : (
                <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
                    <Select
                        label="Measurement"
                        value={type}
                        onChange={(e) => setType(e.target.value)}
                        options={MANUAL_TYPES.map((t) => ({ value: t, label: VITAL_LABELS[t] }))}
                    />
                    {type === "BLOOD_PRESSURE" ? (
                        <div className="grid-2">
                            <TextField label="Systolic (top, mmHg)" inputMode="numeric" value={form.systolic}
                                onChange={(e) => setForm({ ...form, systolic: e.target.value })} />
                            <TextField label="Diastolic (bottom, mmHg)" inputMode="numeric" value={form.diastolic}
                                onChange={(e) => setForm({ ...form, diastolic: e.target.value })} />
                        </div>
                    ) : (
                        <TextField label={`Value (${UNITS[type]})`} inputMode="decimal" value={form.value}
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
            {alerts.data?.length > 0 && (
                <Alert tone="danger" icon={AlertTriangle} title="Recent readings outside the safe range">
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {alerts.data.slice(0, 5).map((a) => (
                            <li key={a._id}>
                                {a.message}: {formatDateTime(a.measuredAt)}
                            </li>
                        ))}
                    </ul>
                </Alert>
            )}

            <div className="row-between">
                <Tabs
                    label="Time range"
                    value={days}
                    onChange={setDays}
                    tabs={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]}
                />
                <Button size="sm" onClick={() => setAdding(true)}>
                    <Plus size={16} aria-hidden /> Add reading
                </Button>
            </div>

            <QueryState
                query={summary}
                empty={
                    <EmptyState
                        icon={Activity}
                        title="No vitals yet"
                        description="Add a reading from your BP monitor or oximeter. Smartwatch sync arrives with the Arogya Mitra mobile app."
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
                                            <span className="stat-label">Latest · {formatDateTime(s.latest?.measuredAt)}</span>
                                        </span>
                                        {s.latest?.source && <Badge>{SOURCE_TEXT[s.latest.source.kind] || humanize(s.latest.source.kind)}</Badge>}
                                    </div>
                                    <TrendChart
                                        title={`${VITAL_LABELS[s.type]} (daily ${["STEPS", "SLEEP"].includes(s.type) ? "total" : "average"})`}
                                        unit={s.unit}
                                        points={toPoints(s)}
                                        series={s.type === "BLOOD_PRESSURE" ? [{ label: "Systolic" }, { label: "Diastolic" }] : undefined}
                                    />
                                </div>
                            </Card>
                        ))}
                    </div>
                )}
            </QueryState>

            {adding && <AddReadingDialog onClose={() => setAdding(false)} />}
        </div>
    );
};

const LabTrendsSection = () => {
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
                    title="No lab trends yet"
                    description="Upload lab reports and choose “Read values with AI” to see how your results change over time."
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
                                                {trend.points.length} result{trend.points.length === 1 ? "" : "s"}
                                                {trend.change !== null && ` · ${trend.change > 0 ? "+" : ""}${trend.change} since first`}
                                            </span>
                                        </span>
                                        <Badge tone={latest.flag === "WITHIN_RANGE" ? "success" : latest.flag === "NOT_EVALUATED" ? undefined : "danger"}>
                                            {latest.flag === "HIGH" ? "Above range" : latest.flag === "LOW" ? "Below range" : latest.flag === "WITHIN_RANGE" ? "In range" : "Not compared"}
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
    const [tab, setTab] = useState("vitals");

    return (
        <div className="stack">
            <PageHeader
                title="My health"
                description="Your vitals and lab results over time, in one place."
            />
            <RequireProfile what="your health trends">
                <Tabs
                    label="Health data"
                    value={tab}
                    onChange={setTab}
                    tabs={[{ value: "vitals", label: "Vitals" }, { value: "labs", label: "Lab trends" }]}
                />
                {tab === "vitals" ? <VitalsSection /> : <LabTrendsSection />}
            </RequireProfile>
            <MedicalDisclaimer />
        </div>
    );
};
