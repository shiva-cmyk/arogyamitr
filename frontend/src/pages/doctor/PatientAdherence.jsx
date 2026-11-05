import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pill } from "lucide-react";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDate, formatNumber } from "../../lib/format";
import { statusLabel } from "../../lib/labels";
import { Badge, EmptyState, QueryState, Tabs } from "../../components/ui";

const pct = (value) =>
    value === null || value === undefined
        ? "—"
        : formatNumber(Math.round(value) / 100, { style: "percent", maximumFractionDigits: 0 });
const tone = (value) => (value === null ? undefined : value >= 80 ? "success" : value >= 50 ? "warning" : "danger");

// Medication adherence for a consented patient (PRESCRIPTIONS scope).
// Every load is logged in the patient's access log.
export const PatientAdherence = ({ patientId }) => {
    const { t } = useTranslation("doctor");
    const [days, setDays] = useState(30);
    const adherence = useQuery({
        queryKey: ["doctor", "adherence", patientId, days],
        queryFn: () => api(`/doctors/patients/${patientId}/adherence?days=${days}`),
    });

    return (
        <div className="stack">
            <div className="row-between">
                <p className="muted" style={{ margin: 0 }}>
                    {t("adherence.description")}
                </p>
                <Tabs
                    label={t("adherence.period")}
                    value={days}
                    onChange={setDays}
                    tabs={[7, 30, 90].map((value) => ({
                        value,
                        label: t("monitoring.days", { count: value }),
                    }))}
                />
            </div>
            <QueryState query={adherence}>
                {(data) => (
                    <div className="stack">
                        {data.overall.due === 0 ? (
                            <EmptyState icon={Pill} title={t("adherence.noDoses")} />
                        ) : (
                            <div className="row" style={{ alignItems: "baseline", gap: "var(--space-3)" }}>
                                <span style={{ fontSize: "2rem", fontWeight: 700 }}>{pct(data.overall.percent)}</span>
                                <span className="muted">
                                    {t("adherence.summary", {
                                        taken: data.overall.taken,
                                        skipped: data.overall.skipped,
                                        missed: data.overall.missed,
                                        count: data.overall.due,
                                    })}
                                </span>
                            </div>
                        )}
                        <div className="table-wrap">
                            <table className="table">
                                <thead>
                                    <tr>
                                        <th scope="col">{t("adherence.columns.medicine")}</th>
                                        <th scope="col">{t("adherence.columns.schedule")}</th>
                                        <th scope="col">{t("adherence.columns.taken")}</th>
                                        <th scope="col">{t("adherence.columns.adherence")}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.schedules.map((schedule) => {
                                        const stats = data.medicines.find((m) => m.scheduleId === schedule._id);
                                        const start = formatDate(`${schedule.startDate}T12:00:00`);
                                        return (
                                            <tr key={schedule._id}>
                                                <td>
                                                    <strong>{schedule.name}</strong> {schedule.dosage}
                                                    {!schedule.active && (
                                                        <>
                                                            {" "}
                                                            <Badge>{statusLabel(schedule.status)}</Badge>
                                                        </>
                                                    )}
                                                </td>
                                                <td>
                                                    {schedule.timesOfDay.join(", ")}
                                                    <br />
                                                    <span className="subtle">
                                                        {schedule.endDate
                                                            ? t("adherence.dateRange", {
                                                                  start,
                                                                  end: formatDate(`${schedule.endDate}T12:00:00`),
                                                              })
                                                            : t("adherence.onwards", { start })}
                                                    </span>
                                                </td>
                                                <td>
                                                    {stats
                                                        ? t("adherence.takenOfDue", { taken: stats.taken, due: stats.due })
                                                        : "—"}
                                                </td>
                                                <td>
                                                    {stats ? <Badge tone={tone(stats.percent)}>{pct(stats.percent)}</Badge> : "—"}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                    {data.schedules.length === 0 && (
                                        <tr>
                                            <td colSpan={4} className="subtle">{t("adherence.noSchedules")}</td>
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
