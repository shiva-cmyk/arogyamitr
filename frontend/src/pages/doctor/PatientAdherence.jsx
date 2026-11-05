import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pill } from "lucide-react";

import { api } from "../../lib/api";
import { formatDate, humanize } from "../../lib/format";
import { Badge, EmptyState, QueryState, Tabs } from "../../components/ui";

const pct = (value) => (value === null || value === undefined ? "—" : `${Math.round(value)}%`);
const tone = (value) => (value === null ? undefined : value >= 80 ? "success" : value >= 50 ? "warning" : "danger");

// Medication adherence for a consented patient (PRESCRIPTIONS scope).
// Every load is logged in the patient's access log.
export const PatientAdherence = ({ patientId }) => {
    const [days, setDays] = useState(30);
    const adherence = useQuery({
        queryKey: ["doctor", "adherence", patientId, days],
        queryFn: () => api(`/doctors/patients/${patientId}/adherence?days=${days}`),
    });

    return (
        <div className="stack">
            <div className="row-between">
                <p className="muted" style={{ margin: 0 }}>
                    Share of due doses the patient marked as taken. Self-reported in the app.
                </p>
                <Tabs
                    label="Period"
                    value={days}
                    onChange={setDays}
                    tabs={[
                        { value: 7, label: "7 days" },
                        { value: 30, label: "30 days" },
                        { value: 90, label: "90 days" },
                    ]}
                />
            </div>
            <QueryState query={adherence}>
                {(data) => (
                    <div className="stack">
                        {data.overall.due === 0 ? (
                            <EmptyState icon={Pill} title="No doses due in this period" />
                        ) : (
                            <div className="row" style={{ alignItems: "baseline", gap: "var(--space-3)" }}>
                                <span style={{ fontSize: "2rem", fontWeight: 700 }}>{pct(data.overall.percent)}</span>
                                <span className="muted">
                                    {data.overall.taken} taken, {data.overall.skipped} skipped, {data.overall.missed} missed of{" "}
                                    {data.overall.due} due
                                </span>
                            </div>
                        )}
                        <div className="table-wrap">
                            <table className="table">
                                <thead>
                                    <tr>
                                        <th scope="col">Medicine</th>
                                        <th scope="col">Schedule</th>
                                        <th scope="col">Taken</th>
                                        <th scope="col">Adherence</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.schedules.map((schedule) => {
                                        const stats = data.medicines.find((m) => m.scheduleId === schedule._id);
                                        return (
                                            <tr key={schedule._id}>
                                                <td>
                                                    <strong>{schedule.name}</strong> {schedule.dosage}
                                                    {!schedule.active && (
                                                        <>
                                                            {" "}
                                                            <Badge>{humanize(schedule.status)}</Badge>
                                                        </>
                                                    )}
                                                </td>
                                                <td>
                                                    {schedule.timesOfDay.join(", ")}
                                                    <br />
                                                    <span className="subtle">
                                                        {formatDate(`${schedule.startDate}T12:00:00`)}
                                                        {schedule.endDate ? ` – ${formatDate(`${schedule.endDate}T12:00:00`)}` : " onwards"}
                                                    </span>
                                                </td>
                                                <td>{stats ? `${stats.taken}/${stats.due}` : "—"}</td>
                                                <td>
                                                    {stats ? <Badge tone={tone(stats.percent)}>{pct(stats.percent)}</Badge> : "—"}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                    {data.schedules.length === 0 && (
                                        <tr>
                                            <td colSpan={4} className="subtle">No medicine schedules.</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </QueryState>
        </div>
    );
};
