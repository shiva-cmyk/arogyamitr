import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { enumLabel, statusLabel } from "../../lib/labels";
import {
    Button,
    Card,
    EmptyState,
    Modal,
    PageHeader,
    QueryState,
    StatusBadge,
    Tabs,
    TextArea,
} from "../../components/ui";

const STATUS_TABS = ["PENDING", "VERIFIED", "REJECTED"];

// Approve / reject dialog shared by hospitals and doctors.
const DecisionDialog = ({ subject, onClose, onDecide, pending, error }) => {
    const { t } = useTranslation("admin");
    const [note, setNote] = useState("");

    return (
        <Modal
            title={t("review.title", { name: subject.title })}
            onClose={onClose}
            footer={
                <>
                    <Button
                        variant="danger"
                        loading={pending}
                        disabled={!note.trim()}
                        onClick={() => onDecide({ approved: false, note })}
                    >
                        {t("common:actions.reject")}
                    </Button>
                    <Button loading={pending} onClick={() => onDecide({ approved: true, note: note || undefined })}>
                        {t("review.approve")}
                    </Button>
                </>
            }
        >
            <dl className="stack-sm">
                {subject.details.map(([label, value]) => (
                    <div key={label} className="row-between">
                        <dt className="muted">{label}</dt>
                        <dd style={{ margin: 0, fontWeight: 600 }}>{value || "—"}</dd>
                    </div>
                ))}
            </dl>
            <TextArea
                label={t("review.note")}
                hint={t("review.noteHint")}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                error={error?.errors?.note}
            />
            {error && !error.errors?.note && <p className="error">{error.message}</p>}
        </Modal>
    );
};

const VerificationQueue = ({ kind }) => {
    const { t } = useTranslation("admin");
    const queryClient = useQueryClient();
    const [status, setStatus] = useState("PENDING");
    const [selected, setSelected] = useState(null);
    const path = kind === "hospitals" ? "/admin/hospitals" : "/admin/doctors";

    const list = useQuery({
        queryKey: ["admin", kind, status],
        queryFn: () => api(`${path}?status=${status}`),
    });

    const decide = useMutation({
        mutationFn: ({ id, decision }) =>
            api(`${path}/${id}/verification`, { method: "PUT", body: decision }),
        onSuccess: () => {
            setSelected(null);
            queryClient.invalidateQueries({ queryKey: ["admin", kind] });
        },
    });

    const hospitalTypeLabel = (type) =>
        type ? t(`hospitalType.${type}`, { defaultValue: enumLabel("hospitalType", type) }) : "";

    const toSubject = (item) =>
        kind === "hospitals"
            ? {
                id: item._id,
                title: item.hospitalName,
                details: [
                    [t("details.registrationNumber"), item.registrationNumber],
                    [t("details.type"), hospitalTypeLabel(item.hospitalType)],
                    [t("details.city"), item.address?.city],
                    [t("details.contact"), item.userId?.email],
                    [t("details.emergencyService"), item.emergencyAvailable ? t("common:actions.yes") : t("common:actions.no")],
                    [t("details.applied"), formatDate(item.createdAt)],
                ],
            }
            : {
                id: item._id,
                title: item.userId?.name || t("common:enum.role.DOCTOR"),
                details: [
                    [t("details.licenceNumber"), item.licenseNumber],
                    [t("details.specialization"), item.specialization],
                    [t("details.qualification"), item.qualification],
                    [t("details.hospital"), item.hospitalId?.hospitalName],
                    [t("details.contact"), item.userId?.email],
                    [t("details.applied"), formatDate(item.createdAt)],
                ],
            };

    const tabs = STATUS_TABS.map((value) => ({ value, label: statusLabel(value) }));

    return (
        <div className="stack">
            <Tabs tabs={tabs} value={status} onChange={setStatus} label={t("queue.statusTabs")} />
            <QueryState
                query={list}
                empty={<EmptyState icon={ShieldCheck} title={t(`queue.empty.${kind}.${status}`)} />}
            >
                {(items) => (
                    <div className="table-wrap">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>{t("queue.columns.name")}</th>
                                    <th>{kind === "hospitals" ? t("queue.columns.registration") : t("queue.columns.licence")}</th>
                                    <th>{kind === "hospitals" ? t("details.city") : t("details.hospital")}</th>
                                    <th>{t("queue.columns.status")}</th>
                                    <th><span className="visually-hidden">{t("queue.columns.actions")}</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {items.map((item) => {
                                    const subject = toSubject(item);
                                    return (
                                        <tr key={item._id}>
                                            <td><strong>{subject.title}</strong></td>
                                            <td className="mono">{subject.details[0][1]}</td>
                                            <td>{kind === "hospitals" ? item.address?.city : item.hospitalId?.hospitalName}</td>
                                            <td><StatusBadge status={item.verificationStatus} /></td>
                                            <td>
                                                <Button size="sm" variant="secondary" onClick={() => setSelected(subject)}>
                                                    {t("queue.review")}
                                                </Button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </QueryState>

            {selected && (
                <DecisionDialog
                    subject={selected}
                    onClose={() => {
                        setSelected(null);
                        decide.reset();
                    }}
                    pending={decide.isPending}
                    error={decide.error}
                    onDecide={(decision) => decide.mutate({ id: selected.id, decision })}
                />
            )}
        </div>
    );
};

export const HospitalsPage = () => {
    const { t } = useTranslation("admin");

    return (
        <>
            <PageHeader title={t("hospitals.title")} description={t("hospitals.description")} />
            <Card><VerificationQueue kind="hospitals" /></Card>
        </>
    );
};

export const DoctorsPage = () => {
    const { t } = useTranslation("admin");

    return (
        <>
            <PageHeader title={t("doctors.title")} description={t("doctors.description")} />
            <Card><VerificationQueue kind="doctors" /></Card>
        </>
    );
};
