import { useState } from "react";
import { Link } from "react-router-dom";
import { BellRing } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDateTime, formatRelative } from "../../lib/format";
import { severityLabel } from "../../lib/labels";
import { useSocketEvent } from "../../lib/useSocketEvent";
import { vitalAlertText } from "../../lib/vitals";
import { Badge, Button, Card, EmptyState, Modal, PageHeader, QueryState, Tabs, TextArea } from "../../components/ui";

const AcknowledgeDialog = ({ alert, onClose }) => {
    const { t } = useTranslation("doctor");
    const queryClient = useQueryClient();
    const [note, setNote] = useState("");

    const ack = useMutation({
        mutationFn: () => api(`/doctors/vital-alerts/${alert._id}/acknowledge`, { method: "PUT", body: { note } }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["doctor", "vital-alerts"] });
            onClose();
        },
    });

    return (
        <Modal
            title={t("alerts.reviewTitle")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                    <Button loading={ack.isPending} onClick={() => ack.mutate()}>{t("alerts.markReviewed")}</Button>
                </>
            }
        >
            <p><strong>{vitalAlertText(alert)}</strong></p>
            <p className="subtle">{t("alerts.measured", { date: formatDateTime(alert.measuredAt) })}</p>
            <TextArea
                label={t("alerts.noteLabel")}
                hint={t("alerts.noteHint")}
                value={note}
                onChange={(e) => setNote(e.target.value)}
            />
            {ack.isError && <p className="error">{ack.error.message}</p>}
        </Modal>
    );
};

// Remote-monitoring triage: vital alerts from patients who share vitals.
export const AlertsPage = () => {
    const { t } = useTranslation("doctor");
    const queryClient = useQueryClient();
    const [status, setStatus] = useState("OPEN");
    const [reviewing, setReviewing] = useState(null);

    const alerts = useQuery({
        queryKey: ["doctor", "vital-alerts", status],
        queryFn: () => api(`/doctors/vital-alerts?status=${status}`),
        refetchInterval: 60000,
    });

    useSocketEvent("notification", (notification) => {
        if (notification.type === "PATIENT_VITAL_ALERT") {
            queryClient.invalidateQueries({ queryKey: ["doctor", "vital-alerts"] });
        }
    });

    return (
        <div className="stack">
            <PageHeader title={t("alerts.title")} description={t("alerts.description")} />
            <Card>
                <div className="stack">
                    <Tabs label={t("alerts.statusTabs")} value={status} onChange={setStatus}
                        tabs={[
                            { value: "OPEN", label: t("alerts.tabOpen") },
                            { value: "ACKNOWLEDGED", label: t("alerts.tabReviewed") },
                        ]} />
                    <QueryState
                        query={alerts}
                        empty={
                            <EmptyState
                                icon={BellRing}
                                title={status === "OPEN" ? t("alerts.emptyOpen") : t("alerts.emptyReviewed")}
                            />
                        }
                    >
                        {(items) => (
                            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                                {[...items]
                                    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "CRITICAL" ? -1 : 1))
                                    .map((alert) => (
                                        <li key={alert._id} className="list-item" style={{ flexWrap: "wrap" }}>
                                            <div className="stack-sm" style={{ gap: 2 }}>
                                                <span className="row" style={{ gap: 8 }}>
                                                    <Badge tone={alert.severity === "CRITICAL" ? "danger" : "warning"}>
                                                        {severityLabel(alert.severity)}
                                                    </Badge>
                                                    <strong>{alert.patientId?.userId?.name || t("patient.fallbackName")}</strong>
                                                </span>
                                                <span>{vitalAlertText(alert)}</span>
                                                <span className="subtle">
                                                    {t(alert.ruleSource === "DOCTOR" ? "alerts.metaYourRule" : "alerts.metaDefaultRule", {
                                                        when: formatRelative(alert.createdAt),
                                                    })}
                                                    {alert.acknowledgementNote &&
                                                        ` · ${t("alerts.metaNote", { note: alert.acknowledgementNote })}`}
                                                </span>
                                            </div>
                                            <div className="row">
                                                <Link className="btn btn-secondary btn-sm" to={`/doctor/patients/${alert.patientId?._id}`}>
                                                    {t("alerts.openRecord")}
                                                </Link>
                                                {alert.status === "OPEN" && (
                                                    <Button size="sm" onClick={() => setReviewing(alert)}>{t("alerts.review")}</Button>
                                                )}
                                            </div>
                                        </li>
                                    ))}
                            </ul>
                        )}
                    </QueryState>
                </div>
            </Card>
            {reviewing && <AcknowledgeDialog alert={reviewing} onClose={() => setReviewing(null)} />}
        </div>
    );
};
