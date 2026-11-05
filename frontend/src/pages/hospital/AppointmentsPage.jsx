import { useState } from "react";
import { Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { CalendarDays } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import "./hospital.css";
import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { statusLabel } from "../../lib/labels";
import {
    Button,
    Card,
    EmptyState,
    PageHeader,
    QueryState,
    StatusBadge,
    Tabs,
    TextArea,
} from "../../components/ui";
import { ConfirmDialog } from "./ConfirmDialog";

const APPOINTMENTS_KEY = ["hospital", "appointments"];
const STATUSES = ["PENDING", "CONFIRMED", "COMPLETED", "CANCELLED", "REJECTED"];

// Changes the hospital is allowed to make from each status.
const ACTIONS = {
    PENDING: ["CONFIRMED", "REJECTED", "CANCELLED"],
    CONFIRMED: ["CANCELLED"],
};

const ACTION_COPY = {
    CONFIRMED: { buttonKey: "appointments.actions.confirm", variant: "primary" },
    REJECTED: {
        buttonKey: "appointments.actions.reject",
        variant: "secondary",
        titleKey: "appointments.reject.title",
        confirmKey: "appointments.reject.confirm",
    },
    CANCELLED: {
        buttonKey: "appointments.actions.cancel",
        variant: "ghost",
        titleKey: "appointments.cancel.title",
        confirmKey: "appointments.cancel.confirm",
    },
};

const ChangeDialog = ({ appointment, status, onClose }) => {
    const { t } = useTranslation("hospital");
    const queryClient = useQueryClient();
    const [reason, setReason] = useState("");
    const copy = ACTION_COPY[status];

    const update = useMutation({
        mutationFn: () =>
            api(`/appointments/${appointment._id}/status`, {
                method: "PUT",
                body: { status, ...(status === "CANCELLED" && reason.trim() ? { cancellationReason: reason.trim() } : {}) },
            }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: APPOINTMENTS_KEY });
            onClose();
        },
        onError: () => queryClient.invalidateQueries({ queryKey: APPOINTMENTS_KEY }),
    });

    return (
        <ConfirmDialog
            title={t(copy.titleKey)}
            confirmLabel={t(copy.confirmKey)}
            pending={update.isPending}
            error={update.error}
            onConfirm={() => update.mutate()}
            onClose={onClose}
        >
            <p>
                <Trans
                    t={t}
                    i18nKey="appointments.dialogSummary"
                    values={{
                        patient: appointment.patientId?.userId?.name || t("appointments.fallbackPatient"),
                        doctor: appointment.doctorId?.userId?.name || t("appointments.fallbackDoctor"),
                        date: formatDateTime(appointment.appointmentDate),
                    }}
                    components={{ strong: <strong /> }}
                />
            </p>
            <p className="muted">{t("appointments.dialogNotified")}</p>
            {status === "CANCELLED" && (
                <TextArea
                    label={t("appointments.cancel.reasonLabel")}
                    hint={t("appointments.cancel.reasonHint")}
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    error={update.error?.errors?.cancellationReason}
                />
            )}
        </ConfirmDialog>
    );
};

const AppointmentRow = ({ appointment, onChange }) => {
    const { t } = useTranslation("hospital");
    const queryClient = useQueryClient();
    const confirm = useMutation({
        mutationFn: () =>
            api(`/appointments/${appointment._id}/status`, { method: "PUT", body: { status: "CONFIRMED" } }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: APPOINTMENTS_KEY }),
    });
    const actions = ACTIONS[appointment.status] || [];
    const doctor = appointment.doctorId;

    return (
        <tr>
            <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(appointment.appointmentDate)}</td>
            <td><strong>{appointment.patientId?.userId?.name || "—"}</strong></td>
            <td>
                {doctor?.userId?.name || "—"}
                {doctor?.specialization && <div className="subtle">{doctor.specialization}</div>}
            </td>
            <td style={{ maxWidth: 260 }}>
                {appointment.reason}
                {appointment.cancellationReason && (
                    <div className="subtle">
                        {t("appointments.cancelledReason", { reason: appointment.cancellationReason })}
                    </div>
                )}
            </td>
            <td><StatusBadge status={appointment.status} /></td>
            <td>
                <div className="row" style={{ gap: "var(--space-2)", flexWrap: "nowrap" }}>
                    {actions.map((status) =>
                        status === "CONFIRMED" ? (
                            <Button
                                key={status}
                                size="sm"
                                loading={confirm.isPending}
                                onClick={() => confirm.mutate()}
                            >
                                {t(ACTION_COPY.CONFIRMED.buttonKey)}
                            </Button>
                        ) : (
                            <Button
                                key={status}
                                size="sm"
                                variant={ACTION_COPY[status].variant}
                                disabled={confirm.isPending}
                                onClick={() => onChange(appointment, status)}
                            >
                                {t(ACTION_COPY[status].buttonKey)}
                            </Button>
                        )
                    )}
                </div>
                {confirm.error && (
                    <span role="alert" className="subtle" style={{ color: "var(--danger-600)" }}>
                        {confirm.error.message}
                    </span>
                )}
            </td>
        </tr>
    );
};

export const AppointmentsPage = () => {
    const { t } = useTranslation("hospital");
    const [tab, setTab] = useState("PENDING");
    const [change, setChange] = useState(null);

    const appointments = useQuery({
        queryKey: APPOINTMENTS_KEY,
        queryFn: () => api("/appointments/hospital"),
    });

    const all = appointments.data || [];
    const tabs = STATUSES.map((status) => {
        const count = all.filter((a) => a.status === status).length;
        return {
            value: status,
            label: count ? t("appointments.tabWithCount", { label: statusLabel(status), n: count }) : statusLabel(status),
        };
    });

    return (
        <div className="stack hospital-page">
            <PageHeader title={t("appointments.title")} description={t("appointments.description")} />
            <Card>
                <div className="stack">
                    <Tabs tabs={tabs} value={tab} onChange={setTab} label={t("appointments.tabsLabel")} />
                    {appointments.error?.status === 404 ? (
                        <EmptyState
                            icon={CalendarDays}
                            title={t("shared.createProfileFirst")}
                            action={<Link to="/hospital/profile">{t("shared.goToProfile")}</Link>}
                        />
                    ) : (
                        <QueryState
                            query={appointments}
                            isEmpty={(data) => !data.some((a) => a.status === tab)}
                            empty={<EmptyState icon={CalendarDays} title={t(`appointments.empty.${tab}`)} />}
                        >
                            {(data) => (
                                <div className="table-wrap">
                                    <table className="table">
                                        <thead>
                                            <tr>
                                                <th>{t("appointments.table.when")}</th>
                                                <th>{t("appointments.table.patient")}</th>
                                                <th>{t("appointments.table.doctor")}</th>
                                                <th>{t("appointments.table.reason")}</th>
                                                <th>{t("appointments.table.status")}</th>
                                                <th><span className="visually-hidden">{t("appointments.table.actions")}</span></th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {data
                                                .filter((a) => a.status === tab)
                                                .map((a) => (
                                                    <AppointmentRow
                                                        key={a._id}
                                                        appointment={a}
                                                        onChange={(appointment, status) => setChange({ appointment, status })}
                                                    />
                                                ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </QueryState>
                    )}
                </div>
            </Card>

            {change && (
                <ChangeDialog
                    appointment={change.appointment}
                    status={change.status}
                    onClose={() => setChange(null)}
                />
            )}
        </div>
    );
};
