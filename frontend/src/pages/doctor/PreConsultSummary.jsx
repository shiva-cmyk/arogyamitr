import { ClipboardList } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDate, formatDateTime } from "../../lib/format";
import { resultFlagLabel, severityLabel } from "../../lib/labels";
import { vitalLabel } from "../../lib/vitals";
import { Badge, Card, QueryState } from "../../components/ui";

const Section = ({ title, children }) => (
    <div className="stack-sm">
        <strong>{title}</strong>
        {children}
    </div>
);

const List = ({ children }) => (
    <ul className="stack-sm" style={{ margin: 0, paddingLeft: 18 }}>
        {children}
    </ul>
);

// One-glance briefing before a consultation, assembled by the server from
// only the parts of the record the patient shares (no AI, DECISIONS D2).
export const PreConsultSummary = ({ patientId }) => {
    const { t } = useTranslation("doctor");

    const summary = useQuery({
        queryKey: ["doctor", "summary", patientId],
        queryFn: () => api(`/doctors/patients/${patientId}/summary`),
        retry: (count, error) => error.status !== 403 && count < 2,
        staleTime: 60000,
    });

    const notShared = <span className="subtle">{t("summary.notShared")}</span>;
    const none = <span className="subtle">{t("summary.none")}</span>;

    return (
        <Card
            title={
                <span className="row">
                    <ClipboardList size={18} aria-hidden /> {t("summary.title")}
                </span>
            }
        >
            <QueryState query={summary}>
                {(data) => (
                    <div className="stack">
                        <span className="subtle">{t("summary.subtitle")}</span>

                        <div className="grid-2">
                            <Section title={t("summary.conditions")}>
                                {data.conditions === null
                                    ? notShared
                                    : data.conditions.length === 0
                                        ? none
                                        : (
                                            <List>
                                                {data.conditions.map((c, i) => (
                                                    <li key={i}>
                                                        {c.condition}
                                                        {c.diagnosedDate && (
                                                            <span className="subtle"> · {formatDate(c.diagnosedDate)}</span>
                                                        )}
                                                    </li>
                                                ))}
                                            </List>
                                        )}
                            </Section>

                            <Section title={t("summary.medicines")}>
                                {data.medicines === null
                                    ? notShared
                                    : data.medicines.items.length === 0
                                        ? none
                                        : (
                                            <>
                                                <List>
                                                    {data.medicines.items.map((m, i) => (
                                                        <li key={i}>
                                                            {m.name} {m.dosage}
                                                            {m.adherencePercent !== null && (
                                                                <span className="subtle">
                                                                    {" · "}
                                                                    {t("summary.adherence", { percent: m.adherencePercent })}
                                                                </span>
                                                            )}
                                                        </li>
                                                    ))}
                                                </List>
                                                {data.medicines.overallAdherencePercent !== null && (
                                                    <span className="subtle">
                                                        {t("summary.overallAdherence", {
                                                            percent: data.medicines.overallAdherencePercent,
                                                            days: data.medicines.days,
                                                        })}
                                                    </span>
                                                )}
                                            </>
                                        )}
                            </Section>

                            <Section title={t("summary.vitals")}>
                                {data.vitals === null
                                    ? notShared
                                    : (
                                        <>
                                            {data.vitals.openAlerts.map((a) => (
                                                <div key={a._id} className="row" style={{ gap: 6 }}>
                                                    <Badge tone={a.severity === "CRITICAL" ? "danger" : "warning"}>
                                                        {severityLabel(a.severity)}
                                                    </Badge>
                                                    <span>
                                                        {vitalLabel(a.type)} {a.reading}
                                                    </span>
                                                </div>
                                            ))}
                                            {data.vitals.latest.length === 0
                                                ? none
                                                : (
                                                    <List>
                                                        {data.vitals.latest.map((v) => (
                                                            <li key={v.type}>
                                                                {vitalLabel(v.type)}: <strong>{v.reading}</strong>
                                                                <span className="subtle"> · {formatDateTime(v.measuredAt)}</span>
                                                            </li>
                                                        ))}
                                                    </List>
                                                )}
                                        </>
                                    )}
                            </Section>

                            <Section title={t("summary.labs")}>
                                {data.labs === null
                                    ? notShared
                                    : data.labs.outOfRange.length === 0
                                        ? <span className="subtle">{t("summary.labsAllInRange")}</span>
                                        : (
                                            <List>
                                                {data.labs.outOfRange.map((l) => (
                                                    <li key={l.code}>
                                                        {l.displayName}: <strong>{l.value} {l.unit}</strong>{" "}
                                                        <Badge tone="danger">{resultFlagLabel(l.flag)}</Badge>
                                                        <span className="subtle">
                                                            {" · "}
                                                            {formatDate(l.date)}
                                                            {l.change !== null &&
                                                                ` · ${t("summary.changeSinceFirst", {
                                                                    change: `${l.change > 0 ? "+" : ""}${l.change}`,
                                                                })}`}
                                                        </span>
                                                    </li>
                                                ))}
                                            </List>
                                        )}
                            </Section>
                        </div>

                        <Section title={t("summary.lastVisit")}>
                            {data.lastVisit === null
                                ? notShared
                                : !data.lastVisit
                                    ? none
                                    : (
                                        <div className="stack-sm">
                                            <span>
                                                {formatDate(data.lastVisit.date)} · {data.lastVisit.reason}
                                            </span>
                                            {data.lastVisit.diagnosis && (
                                                <span>{t("summary.diagnosis", { diagnosis: data.lastVisit.diagnosis })}</span>
                                            )}
                                            {data.lastVisit.doctorNotes && (
                                                <span className="muted">{data.lastVisit.doctorNotes}</span>
                                            )}
                                        </div>
                                    )}
                        </Section>
                    </div>
                )}
            </QueryState>
        </Card>
    );
};
