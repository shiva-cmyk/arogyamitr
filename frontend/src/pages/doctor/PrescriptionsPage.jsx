import { useCallback, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ClipboardList, ClipboardPen, Search } from "lucide-react";

import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate } from "../../lib/format";
import {
    Alert,
    Button,
    Card,
    EmptyState,
    Modal,
    PageHeader,
    QueryState,
    StatusBadge,
    Tabs,
} from "../../components/ui";
import { ProfileGate, VerificationBanner } from "./shared";
import { PrescriptionView } from "./PrescriptionFormPage";
import { keys, patientName, prescriberLine, usePrescriptions } from "./doctorData";

const STATUS_TABS = [
    { value: "ACTIVE", label: "Active" },
    { value: "COMPLETED", label: "Completed" },
    { value: "CANCELLED", label: "Cancelled" },
    { value: "ALL", label: "All" },
];

const PrescriptionDialog = ({ prescription, doctorLine, onClose }) => {
    const queryClient = useQueryClient();
    const [confirmCancel, setConfirmCancel] = useState(false);

    const update = useMutation({
        mutationFn: (status) =>
            api(`/prescriptions/${prescription._id}/status`, { method: "PUT", body: { status } }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: keys.prescriptions }),
        onSuccess: onClose,
    });

    if (confirmCancel) {
        return (
            <Modal
                title="Cancel this prescription?"
                onClose={() => setConfirmCancel(false)}
                footer={
                    <>
                        <Button variant="secondary" onClick={() => setConfirmCancel(false)} disabled={update.isPending}>
                            Keep it
                        </Button>
                        <Button variant="danger" loading={update.isPending} onClick={() => update.mutate("CANCELLED")}>
                            Cancel prescription
                        </Button>
                    </>
                }
            >
                <p>
                    {patientName(prescription.patientId)} will see this prescription as cancelled and should
                    stop following it. This can't be undone.
                </p>
                {update.error && <Alert tone="danger">{update.error.message}</Alert>}
            </Modal>
        );
    }

    const active = prescription.status === "ACTIVE";

    return (
        <Modal
            title={`Prescription for ${patientName(prescription.patientId)}`}
            onClose={onClose}
            footer={
                active && (
                    <>
                        <Button variant="secondary" onClick={() => setConfirmCancel(true)} disabled={update.isPending}>
                            Cancel prescription
                        </Button>
                        <Button loading={update.isPending} onClick={() => update.mutate("COMPLETED")}>
                            Mark course completed
                        </Button>
                    </>
                )
            }
        >
            <div className="row-between">
                <StatusBadge status={prescription.status} />
                {prescription.appointmentId?.appointmentDate && (
                    <span className="subtle">
                        Consultation {formatDate(prescription.appointmentId.appointmentDate)}
                    </span>
                )}
            </div>
            <PrescriptionView prescription={prescription} patient={prescription.patientId} doctorLine={doctorLine} />
            {update.error && <Alert tone="danger">{update.error.message}</Alert>}
        </Modal>
    );
};

const PrescriptionsContent = ({ profile }) => {
    const location = useLocation();
    const [status, setStatus] = useState("ACTIVE");
    const [search, setSearch] = useState("");
    const [selectedId, setSelectedId] = useState(null);
    const prescriptions = usePrescriptions();
    const close = useCallback(() => setSelectedId(null), []);
    const issuedFor = location.state?.issuedFor;

    const { user } = useAuth();
    const doctorLine = prescriberLine(profile, user?.name);
    const term = search.trim().toLowerCase();
    const selected = prescriptions.data?.find((rx) => rx._id === selectedId);

    return (
        <div className="stack">
            <VerificationBanner profile={profile} />
            {issuedFor && (
                <Alert tone="success" icon={CheckCircle2}>
                    Prescription issued. {issuedFor} has been notified.
                </Alert>
            )}
            <Card>
                <div className="stack">
                    <div className="dr-shrink">
                        <Tabs tabs={STATUS_TABS} value={status} onChange={setStatus} label="Prescription status" />
                    </div>
                    <div className="row" style={{ gap: "var(--space-2)", flexWrap: "nowrap", maxWidth: 360 }}>
                        <Search size={18} aria-hidden className="muted" />
                        <label htmlFor="rx-search" className="visually-hidden">
                            Search by patient, diagnosis or medicine
                        </label>
                        <input
                            id="rx-search"
                            className="input"
                            type="search"
                            placeholder="Patient, diagnosis or medicine"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                    </div>
                    <QueryState
                        query={prescriptions}
                        empty={
                            <EmptyState
                                icon={ClipboardList}
                                title="No prescriptions yet"
                                description="After you complete a consultation, write its prescription from the appointment."
                            />
                        }
                    >
                        {(items) => {
                            const visible = items.filter(
                                (rx) =>
                                    (status === "ALL" || rx.status === status) &&
                                    (!term ||
                                        patientName(rx.patientId).toLowerCase().includes(term) ||
                                        rx.diagnosis.toLowerCase().includes(term) ||
                                        rx.medicines.some((m) => m.name.toLowerCase().includes(term)))
                            );

                            if (visible.length === 0) {
                                return <EmptyState icon={ClipboardList} title="No prescriptions match" />;
                            }

                            return (
                                <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                                    {visible.map((rx) => (
                                        <li key={rx._id}>
                                            <button
                                                type="button"
                                                className="dr-option"
                                                onClick={() => setSelectedId(rx._id)}
                                                aria-label={`View prescription for ${patientName(rx.patientId)}, ${formatDate(rx.prescriptionDate)}: ${rx.diagnosis}`}
                                            >
                                                <span className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
                                                    <strong>{patientName(rx.patientId)}</strong>
                                                    <span>{rx.diagnosis}</span>
                                                    <span className="subtle">
                                                        {rx.medicines.map((m) => m.name).join(", ")}
                                                    </span>
                                                </span>
                                                <span className="stack-sm" style={{ gap: 4, alignItems: "flex-end", flexShrink: 0 }}>
                                                    <StatusBadge status={rx.status} />
                                                    <span className="subtle">{formatDate(rx.prescriptionDate)}</span>
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            );
                        }}
                    </QueryState>
                </div>
            </Card>
            {selected && <PrescriptionDialog prescription={selected} doctorLine={doctorLine} onClose={close} />}
        </div>
    );
};

export const PrescriptionsPage = () => (
    <>
        <PageHeader
            title="Prescriptions"
            description="Everything you've prescribed. Mark a course completed or cancel it if it should stop."
            actions={
                <Link to="/doctor/prescriptions/new" className="btn btn-primary">
                    <ClipboardPen size={18} aria-hidden /> Write prescription
                </Link>
            }
        />
        <ProfileGate>{(profile) => <PrescriptionsContent profile={profile} />}</ProfileGate>
    </>
);
