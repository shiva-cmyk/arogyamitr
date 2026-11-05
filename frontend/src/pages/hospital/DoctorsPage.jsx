import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import "./hospital.css";
import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { statusLabel } from "../../lib/labels";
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
    TextArea,
} from "../../components/ui";
import { useHospitalProfile, useStableCallback } from "./hospitalApi";

const STATUS_TABS = ["PENDING", "VERIFIED", "REJECTED"];

const DOCTORS_KEY = ["hospital", "doctors"];

const ReviewDialog = ({ doctor, onClose }) => {
    const { t } = useTranslation("hospital");
    const queryClient = useQueryClient();
    const [note, setNote] = useState("");
    const [rejecting, setRejecting] = useState(false);

    const decide = useMutation({
        mutationFn: (decision) =>
            api(`/hospitals/doctors/${doctor._id}/verification`, { method: "PUT", body: decision }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: DOCTORS_KEY });
            onClose();
        },
    });

    const close = useStableCallback(() => !decide.isPending && onClose());
    const noteError =
        decide.error?.errors?.note || (rejecting && !note.trim() ? t("doctors.review.noteRequired") : undefined);
    const details = [
        ["email", t("doctors.review.email"), doctor.userId?.email],
        ["phone", t("doctors.review.phone"), doctor.userId?.phone],
        ["licence", t("doctors.review.licenceNo"), doctor.licenseNumber],
        ["specialization", t("doctors.review.specialization"), doctor.specialization],
        ["qualification", t("doctors.review.qualification"), doctor.qualification],
        [
            "experience",
            t("doctors.review.experience"),
            doctor.experience !== undefined ? t("doctors.review.experienceYears", { count: doctor.experience }) : null,
        ],
        ["status", t("doctors.review.status"), <StatusBadge key="s" status={doctor.verificationStatus} />],
        ["applied", t("doctors.review.applied"), formatDate(doctor.createdAt)],
    ];

    return (
        <Modal
            title={
                doctor.userId?.name
                    ? t("doctors.review.title", { name: doctor.userId.name })
                    : t("doctors.review.titleNoName")
            }
            onClose={close}
            footer={
                <>
                    <Button
                        variant="danger"
                        loading={decide.isPending && decide.variables?.approved === false}
                        disabled={decide.isPending}
                        onClick={() => {
                            setRejecting(true);
                            if (note.trim()) decide.mutate({ approved: false, note: note.trim() });
                        }}
                    >
                        {t("doctors.review.reject")}
                    </Button>
                    <Button
                        loading={decide.isPending && decide.variables?.approved === true}
                        disabled={decide.isPending || doctor.verificationStatus === "VERIFIED"}
                        onClick={() => decide.mutate({ approved: true, note: note.trim() || undefined })}
                    >
                        {t("doctors.review.approve")}
                    </Button>
                </>
            }
        >
            <dl className="stack-sm" style={{ margin: 0 }}>
                {details.map(([id, label, value]) => (
                    <div key={id} className="row-between">
                        <dt className="muted">{label}</dt>
                        <dd style={{ margin: 0, fontWeight: 600 }}>{value || "—"}</dd>
                    </div>
                ))}
            </dl>
            {doctor.verificationNote && (
                <p className="subtle">{t("doctors.review.previousNote", { note: doctor.verificationNote })}</p>
            )}
            <p className="muted">{t("doctors.review.checkLicence")}</p>
            <TextArea
                label={t("doctors.review.note")}
                hint={t("doctors.review.noteHint")}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                error={noteError}
            />
            {decide.error && !decide.error.errors?.note && (
                <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                    {decide.error.status === 403 ? t("doctors.review.hospitalNotVerified") : decide.error.message}
                </p>
            )}
        </Modal>
    );
};

export const DoctorsPage = () => {
    const { t } = useTranslation("hospital");
    const [status, setStatus] = useState("PENDING");
    const [selected, setSelected] = useState(null);
    const closeReview = useStableCallback(() => setSelected(null));
    const profile = useHospitalProfile();

    const doctors = useQuery({
        queryKey: [...DOCTORS_KEY, status],
        queryFn: () => api(`/hospitals/doctors?status=${status}`),
    });

    const unverified = profile.data && !profile.data.isVerified;
    const tabs = STATUS_TABS.map((value) => ({ value, label: statusLabel(value) }));

    return (
        <div className="stack hospital-page">
            <PageHeader title={t("doctors.title")} description={t("doctors.description")} />

            {unverified && (
                <Alert tone="warning" icon={ShieldAlert} title={t("doctors.unverifiedTitle")}>
                    {t("doctors.unverifiedBody")}
                </Alert>
            )}

            <Card>
                <div className="stack">
                    <Tabs tabs={tabs} value={status} onChange={setStatus} label={t("doctors.tabsLabel")} />
                    {doctors.error?.status === 404 ? (
                        <EmptyState
                            icon={ShieldCheck}
                            title={t("shared.createProfileFirst")}
                            action={<Link to="/hospital/profile">{t("shared.goToProfile")}</Link>}
                        />
                    ) : (
                        <QueryState
                            query={doctors}
                            empty={<EmptyState icon={ShieldCheck} title={t(`doctors.empty.${status}`)} />}
                        >
                            {(items) => (
                                <div className="table-wrap">
                                    <table className="table">
                                        <thead>
                                            <tr>
                                                <th>{t("doctors.table.name")}</th>
                                                <th>{t("doctors.table.licence")}</th>
                                                <th>{t("doctors.table.specialization")}</th>
                                                <th>{t("doctors.table.status")}</th>
                                                <th><span className="visually-hidden">{t("doctors.table.actions")}</span></th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {items.map((doctor) => (
                                                <tr key={doctor._id}>
                                                    <td>
                                                        <strong>{doctor.userId?.name || "—"}</strong>
                                                        <div className="subtle">{doctor.userId?.email}</div>
                                                    </td>
                                                    <td className="mono">{doctor.licenseNumber}</td>
                                                    <td>{doctor.specialization}</td>
                                                    <td><StatusBadge status={doctor.verificationStatus} /></td>
                                                    <td>
                                                        <Button size="sm" variant="secondary" onClick={() => setSelected(doctor)}>
                                                            {t("doctors.table.review")}
                                                        </Button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </QueryState>
                    )}
                </div>
            </Card>

            {selected && <ReviewDialog doctor={selected} onClose={closeReview} />}
        </div>
    );
};
