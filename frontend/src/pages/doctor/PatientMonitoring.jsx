import { useState } from "react";
import { Activity, TestTube } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { formatDateTime, humanize } from "../../lib/format";
import { Badge, Button, EmptyState, QueryState, Tabs } from "../../components/ui";
import { TrendChart } from "../../components/TrendChart";
import { vitalLabel } from "../../lib/vitals";

const SOURCE_TEXT = {
    WEARABLE: "Wearable (consumer grade)",
    CLINICAL_DEVICE: "Medical device",
    MANUAL: "Patient-entered",
    LAB: "Lab",
};

const toPoints = (summary) =>
    summary.days.map((day) => ({
        date: day.date,
        values:
            summary.type === "BLOOD_PRESSURE"
                ? [day.systolicAvg, day.diastolicAvg]
                : [day.total ?? day.avg],
        note: `${day.count} reading${day.count === 1 ? "" : "s"} · ${(day.sources || []).map((s) => SOURCE_TEXT[s] || s).join(", ")}`,
    }));

const ruleText = (rule) => {
    const parts = [];
    if (rule.min != null) parts.push(`< ${rule.min}`);
    if (rule.max != null) parts.push(`${rule.type === "BLOOD_PRESSURE" ? "systolic ≥" : ">"} ${rule.max}`);
    if (rule.diastolicMax != null) parts.push(`diastolic ≥ ${rule.diastolicMax}`);
    return `${parts.join(" or ")} → ${humanize(rule.severity)}`;
};

// Per-patient alert thresholds; empty fields reset a type to the defaults.
const ThresholdEditor = ({ patientId }) => {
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
                    <strong>Alert thresholds</strong>
                    <span className="subtle">
                        Readings outside these limits notify the patient and you. Platform defaults
                        apply until you set your own.
                    </span>
                    <ul className="stack-sm" style={{ listStyle: "none", padding: 0, margin: 0 }}>
                        {items.map((item) => (
                            <li key={item.type} className="list-item" style={{ flexWrap: "wrap" }}>
                                <div className="stack-sm" style={{ gap: 2 }}>
                                    <span>
                                        <strong>{vitalLabel(item.type)}</strong>{" "}
                                        <Badge tone={item.source === "DOCTOR" ? "brand" : undefined}>
                                            {item.source === "DOCTOR" ? "Your rule" : "Default"}
                                        </Badge>
                                    </span>
                                    {item.rules.map((rule, i) => (
                                        <span key={i} className="subtle">{ruleText({ ...rule, type: item.type })}</span>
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
                                            <input className="input" style={{ width: 90 }} placeholder="Min" aria-label="Minimum"
                                                inputMode="decimal" value={editing.min ?? ""}
                                                onChange={(e) => setEditing({ ...editing, min: e.target.value })} />
                                        )}
                                        <input className="input" style={{ width: 110 }}
                                            placeholder={item.type === "BLOOD_PRESSURE" ? "Systolic ≥" : "Max"}
                                            aria-label="Maximum" inputMode="decimal" value={editing.max ?? ""}
                                            onChange={(e) => setEditing({ ...editing, max: e.target.value })} />
                                        {item.type === "BLOOD_PRESSURE" && (
                                            <input className="input" style={{ width: 110 }} placeholder="Diastolic ≥"
                                                aria-label="Diastolic maximum" inputMode="decimal" value={editing.diastolicMax ?? ""}
                                                onChange={(e) => setEditing({ ...editing, diastolicMax: e.target.value })} />
                                        )}
                                        <select className="select" style={{ width: 130 }} aria-label="Severity" value={editing.severity}
                                            onChange={(e) => setEditing({ ...editing, severity: e.target.value })}>
                                            <option value="WARNING">Warning</option>
                                            <option value="CRITICAL">Critical</option>
                                        </select>
                                        <Button size="sm" type="submit" loading={save.isPending}>Save</Button>
                                        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                                        {save.isError && <span className="error">{save.error.message}</span>}
                                    </form>
                                ) : (
                                    <Button size="sm" variant="secondary" onClick={() => {
                                        const current = item.source === "DOCTOR" ? item.rules[0] : {};
                                        setEditing({ type: item.type, severity: current.severity || "WARNING", min: current.min, max: current.max, diastolicMax: current.diastolicMax });
                                    }}>
                                        Set limits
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
    const [days, setDays] = useState("30");
    const summary = useQuery({
        queryKey: ["doctor", "vitals", patientId, days],
        queryFn: () => api(`/doctors/patients/${patientId}/vitals/summary?days=${days}`),
        retry: (count, error) => error.status !== 403 && count < 2,
    });

    return (
        <div className="stack">
            <Tabs
                label="Time range"
                value={days}
                onChange={setDays}
                tabs={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]}
            />
            <QueryState
                query={summary}
                isEmpty={(data) => !data.some((s) => s.days.length)}
                empty={<EmptyState icon={Activity} title="No vitals in this period" />}
            >
                {(series) => (
                    <div className="grid-2">
                        {series.filter((s) => s.days.length).map((s) => (
                            <div key={s.type} className="card card-tight">
                                <TrendChart
                                    title={`${vitalLabel(s.type)} (daily ${["STEPS", "SLEEP"].includes(s.type) ? "total" : "average"})`}
                                    unit={s.unit}
                                    points={toPoints(s)}
                                    series={s.type === "BLOOD_PRESSURE" ? [{ label: "Systolic" }, { label: "Diastolic" }] : undefined}
                                />
                                {s.latest && (
                                    <span className="subtle">
                                        Latest {formatDateTime(s.latest.measuredAt)} · {SOURCE_TEXT[s.latest.source?.kind] || "—"}
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </QueryState>
            <ThresholdEditor patientId={patientId} />
            <p className="disclaimer">
                Wearable readings are consumer-grade and can be affected by fit and movement.
                Confirm clinically before acting.
            </p>
        </div>
    );
};

export const LabTrends = ({ trends }) =>
    trends?.length ? (
        <div className="grid-2">
            {trends.map((trend) => (
                <div key={trend.code} className="card card-tight">
                    <TrendChart
                        title={`${trend.displayName}${trend.change !== null ? ` (${trend.change > 0 ? "+" : ""}${trend.change} since first)` : ""}`}
                        unit={trend.latest.unit || ""}
                        points={trend.points.map((p) => ({ date: p.date, values: [p.value], note: `${p.reportTitle}${p.confirmed ? " · confirmed by patient" : ""}` }))}
                        band={{ min: trend.latest.referenceMin, max: trend.latest.referenceMax }}
                    />
                </div>
            ))}
        </div>
    ) : (
        <EmptyState icon={TestTube} title="No lab trends yet" description="Trends appear once the patient's uploaded reports have been read." />
    );
