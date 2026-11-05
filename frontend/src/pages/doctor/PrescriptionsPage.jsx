import { useCallback, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ClipboardList, ClipboardPen, Search } from "lucide-react";
import { useTranslation } from "react-i18next";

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

// Labels come from doctor:prescriptions.tabs.<value>
const STATUS_TABS = ["ACTIVE", "COMPLETED", "CANCELLED", "ALL"];

const PrescriptionDialog = ({ prescription, doctorLine, onClose }) => {
    const { t } = useTranslation("doctor");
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
                title={t("prescriptions.cancelConfirmTitle")}
                onClose={() => setConfirmCancel(false)}
                footer={
                    <>
                        <Button variant="secondary" onClick={() => setConfirmCancel(false)} disabled={update.isPending}>
                            {t("prescriptions.keepIt")}
                        </Button>
                        <Button variant="danger" loading={update.isPending} onClick={() => update.mutate("CANCELLED")}>
                            {t("prescriptions.cancelPrescription")}
                        </Button>
                    </>
                }
            >
                <p>{t("prescriptions.cancelConfirmBody", { name: patientName(prescription.patientId, t) })}</p>
                {update.error && <Alert tone="danger">{update.error.message}</Alert>}
            </Modal>
        );
    }

    const active = prescription.status === "ACTIVE";

    return (
        <Modal
            title={t("prescriptions.dialogTitle", { name: patientName(prescription.patientId, t) })}
            onClose={onClose}
            footer={
                active && (
                    <>
                        <Button variant="secondary" onClick={() => setConfirmCancel(true)} disabled={update.isPending}>
                            {t("prescriptions.cancelPrescription")}
                        </Button>
                        <Button loading={update.isPending} onClick={() => update.mutate("COMPLETED")}>
                            {t("prescriptions.markCompleted")}
                        </Button>
                    </>
                )
            }
        >
            <div className="row-between">
                <StatusBadge status={prescription.status} />
                {prescription.appointmentId?.appointmentDate && (
                    <span className="subtle">
                        {t("prescriptions.consultationDate", {
                            date: formatDate(prescription.appointmentId.appointmentDate),
                        })}
                    </span>
                )}
            </div>
            <PrescriptionView prescription={prescription} patient={prescription.patientId} doctorLine={doctorLine} />
            {update.error && <Alert tone="danger">{update.error.message}</Alert>}
        </Modal>
    );
};

const PrescriptionsContent = ({ profile }) => {
    const { t } = useTranslation("doctor");
    const location = useLocation();
    const [status, setStatus] = useState("ACTIVE");
    const [search, setSearch] = useState("");
    const [selectedId, setSelectedId] = useState(null);
    const prescriptions = usePrescriptions();
    const close = useCallback(() => setSelectedId(null), []);
    const issuedFor = location.state?.issuedFor;

    const { user } = useAuth();
    const doctorLine = prescriberLine(profile, user?.name, t);
    const term = search.trim().toLowerCase();
    const selected = prescriptions.data?.find((rx) => rx._id === selectedId);
    const tabs = STATUS_TABS.map((value) => ({ value, label: t(`prescriptions.tabs.${value}`) }));

    return (
        <div className="stack">
            <VerificationBanner profile={profile} />
            {issuedFor && (
                <Alert tone="success" icon={CheckCircle2}>
                    {t("prescriptions.issued", { name: issuedFor })}
                </Alert>
            )}
            <Card>
                <div className="stack">
                    <div className="dr-shrink">
                        <Tabs tabs={tabs} value={status} onChange={setStatus} label={t("prescriptions.statusTabs")} />
                    </div>
                    <div className="row" style={{ gap: "var(--space-2)", flexWrap: "nowrap", maxWidth: 360 }}>
                        <Search size={18} aria-hidden className="muted" />
                        <label htmlFor="rx-search" className="visually-hidden">
                            {t("prescriptions.searchLabel")}
                        </label>
                        <input
                            id="rx-search"
                            className="input"
                            type="search"
                            placeholder={t("prescriptions.searchPlaceholder")}
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                    </div>
                    <QueryState
                        query={prescriptions}
                        empty={
                            <EmptyState
                                icon={ClipboardList}
                                title={t("prescriptions.emptyTitle")}
                                description={t("prescriptions.emptyDescription")}
                            />
                        }
                    >
                        {(items) => {
                            const visible = items.filter(
                                (rx) =>
                                    (status === "ALL" || rx.status === status) &&
                                    (!term ||
                                        patientName(rx.patientId, t).toLowerCase().includes(term) ||
                                        rx.diagnosis.toLowerCase().includes(term) ||
                                        rx.medicines.some((m) => m.name.toLowerCase().includes(term)))
                            );

                            if (visible.length === 0) {
                                return <EmptyState icon={ClipboardList} title={t("prescriptions.noMatches")} />;
                            }

                            return (
                                <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                                    {visible.map((rx) => (
                                        <li key={rx._id}>
                                            <button
                                                type="button"
                                                className="dr-option"
                                                onClick={() => setSelectedId(rx._id)}
                                                aria-label={t("prescriptions.viewAria", {
                                                    name: patientName(rx.patientId, t),
                                                    date: formatDate(rx.prescriptionDate),
                                                    diagnosis: rx.diagnosis,
                                                })}
                                            >
                                                <span className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
                                                    <strong>{patientName(rx.patientId, t)}</strong>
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

export const PrescriptionsPage = () => {
    const { t } = useTranslation("doctor");

    return (
        <>
            <PageHeader
                title={t("prescriptions.title")}
                description={t("prescriptions.description")}
                actions={
                    <Link to="/doctor/prescriptions/new" className="btn btn-primary">
                        <ClipboardPen size={18} aria-hidden /> {t("appointment.writePrescription")}
                    </Link>
                }
            />
            <ProfileGate>{(profile) => <PrescriptionsContent profile={profile} />}</ProfileGate>
        </>
    );
};
