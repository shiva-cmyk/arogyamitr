import { useState } from "react";
import { Link } from "react-router-dom";
import { BellRing } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { formatDateTime, formatRelative, humanize } from "../../lib/format";
import { useSocketEvent } from "../../lib/useSocketEvent";
import { Badge, Button, Card, EmptyState, Modal, PageHeader, QueryState, Tabs, TextArea } from "../../components/ui";

const AcknowledgeDialog = ({ alert, onClose }) => {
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
            title="Review alert"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                    <Button loading={ack.isPending} onClick={() => ack.mutate()}>Mark reviewed</Button>
                </>
            }
        >
            <p><strong>{alert.message}</strong></p>
            <p className="subtle">Measured {formatDateTime(alert.measuredAt)}</p>
            <TextArea
                label="Note to the patient (optional)"
                hint="For example the advice you gave. The patient is notified that you reviewed it."
                value={note}
                onChange={(e) => setNote(e.target.value)}
            />
            {ack.isError && <p className="error">{ack.error.message}</p>}
        </Modal>
    );
};

// Remote-monitoring triage: vital alerts from patients who share vitals.
export const AlertsPage = () => {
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
            <PageHeader
                title="Vital alerts"
                description="Readings outside the safe range from patients who share their vitals with you. Critical alerts come first."
            />
            <Card>
                <div className="stack">
                    <Tabs label="Alert status" value={status} onChange={setStatus}
                        tabs={[{ value: "OPEN", label: "Needs review" }, { value: "ACKNOWLEDGED", label: "Reviewed" }]} />
                    <QueryState
                        query={alerts}
                        empty={<EmptyState icon={BellRing} title={status === "OPEN" ? "No alerts need review" : "No reviewed alerts"} />}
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
                                                        {humanize(alert.severity)}
                                                    </Badge>
                                                    <strong>{alert.patientId?.userId?.name || "Patient"}</strong>
                                                </span>
                                                <span>{alert.message}</span>
                                                <span className="subtle">
                                                    {formatRelative(alert.createdAt)} · rule: {alert.ruleSource === "DOCTOR" ? "yours" : "default"}
                                                    {alert.acknowledgementNote && ` · note: ${alert.acknowledgementNote}`}
                                                </span>
                                            </div>
                                            <div className="row">
                                                <Link className="btn btn-secondary btn-sm" to={`/doctor/patients/${alert.patientId?._id}`}>
                                                    Open record
                                                </Link>
                                                {alert.status === "OPEN" && (
                                                    <Button size="sm" onClick={() => setReviewing(alert)}>Review</Button>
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
