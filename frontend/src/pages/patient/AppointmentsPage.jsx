import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDateTime, formatRelative } from "../../lib/format";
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
import { RequireProfile } from "./PatientComponents";
import { AppointmentConsultActions, ModeBadge } from "../../components/consult/AppointmentConsultActions";
import {
    doctorName,
    fieldErrors,
    isCancelledAppointment,
    isUpcomingAppointment,
    keys,
    useAppointments,
} from "./patientData";

const TABS = ["upcoming", "past", "cancelled"];

const byTab = {
    upcoming: (items) => items.filter(isUpcomingAppointment),
    past: (items) =>
        items
            .filter((item) => !isUpcomingAppointment(item) && !isCancelledAppointment(item))
            .reverse(),
    cancelled: (items) => items.filter(isCancelledAppointment).reverse(),
};

// Statuses with a one-line explanation under `appointments.statusHelp`.
const STATUS_HELP = ["PENDING", "CONFIRMED", "REJECTED"];

const CancelDialog = ({ appointment, onClose }) => {
    const { t } = useTranslation("patient");
    const queryClient = useQueryClient();
    const [reason, setReason] = useState("");

    const cancel = useMutation({
        mutationFn: () =>
            api(`/appointments/${appointment._id}/status`, {
                method: "PUT",
                body: { status: "CANCELLED", cancellationReason: reason.trim() },
            }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: keys.appointments });
            onClose();
        },
    });

    return (
        <Modal
            title={t("appointments.cancelDialog.title")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("appointments.cancelDialog.keep")}</Button>
                    <Button
                        variant="danger"
                        loading={cancel.isPending}
                        disabled={reason.trim().length < 2}
                        onClick={() => cancel.mutate()}
                    >
                        {t("appointments.cancelDialog.confirm")}
                    </Button>
                </>
            }
        >
            <p>
                <Trans
                    t={t}
                    i18nKey="appointments.cancelDialog.body"
                    values={{
                        doctor: doctorName(appointment.doctorId),
                        date: formatDateTime(appointment.appointmentDate),
                    }}
                    components={{ strong: <strong /> }}
                />
            </p>
            <TextArea
                label={t("appointments.cancelDialog.reasonLabel")}
                hint={t("appointments.cancelDialog.reasonHint")}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                error={fieldErrors(cancel.error).cancellationReason}
            />
            {cancel.isError && !fieldErrors(cancel.error).cancellationReason && (
                <Alert tone="danger" title={t("appointments.cancelDialog.failed")}>{cancel.error.message}</Alert>
            )}
        </Modal>
    );
};

const AppointmentItem = ({ appointment, onCancel }) => {
    const { t } = useTranslation("patient");
    const upcoming = isUpcomingAppointment(appointment);

    return (
        <li className="list-item" style={{ flexWrap: "wrap" }}>
            <div className="stack-sm" style={{ gap: 2, flex: 1, minWidth: 220 }}>
                <strong>{doctorName(appointment.doctorId)}</strong>
                <span className="subtle">
                    {[appointment.doctorId?.specialization, appointment.hospitalId?.hospitalName]
                        .filter(Boolean)
                        .join(" · ")}
                </span>
                <span>
                    {formatDateTime(appointment.appointmentDate)}
                    {upcoming && <span className="subtle"> ({formatRelative(appointment.appointmentDate)})</span>}
                </span>
                {appointment.reason && <span className="muted">{t("appointments.reason", { reason: appointment.reason })}</span>}
                {appointment.doctorNotes && <span className="muted">{t("appointments.doctorNote", { note: appointment.doctorNotes })}</span>}
                {appointment.cancellationReason && (
                    <span className="muted">
                        {t(appointment.cancelledBy === "PATIENT" ? "appointments.youCancelled" : "appointments.cancelledReason", {
                            reason: appointment.cancellationReason,
                        })}
                    </span>
                )}
                {STATUS_HELP.includes(appointment.status) && (
                    <span className="subtle">{t(`appointments.statusHelp.${appointment.status}`)}</span>
                )}
            </div>
            <div className="stack-sm" style={{ alignItems: "flex-end" }}>
                <span className="row" style={{ gap: "var(--space-2)" }}>
                    <ModeBadge appointment={appointment} />
                    <StatusBadge status={appointment.status} />
                </span>
                <span className="row" style={{ gap: "var(--space-2)", justifyContent: "flex-end" }}>
                    <AppointmentConsultActions
                        appointment={appointment}
                        callPath={`/patient/appointments/${appointment._id}/consult`}
                        otherName={doctorName(appointment.doctorId)}
                    />
                </span>
                {upcoming && (
                    <Button variant="secondary" size="sm" onClick={() => onCancel(appointment)}>
                        {t("appointments.cancel")}
                    </Button>
                )}
            </div>
        </li>
    );
};

export const AppointmentsPage = () => {
    const { t } = useTranslation("patient");
    const appointments = useAppointments();
    const [tab, setTab] = useState("upcoming");
    const [cancelling, setCancelling] = useState(null);

    return (
        <div className="stack">
            <PageHeader
                title={t("appointments.title")}
                description={t("appointments.description")}
                actions={<Link className="btn btn-primary" to="/patient/doctors">{t("appointments.bookNew")}</Link>}
            />
            <RequireProfile what="appointments">
                <Card>
                    <div className="stack">
                        <Tabs
                            tabs={TABS.map((value) => ({ value, label: t(`appointments.tabs.${value}`) }))}
                            value={tab}
                            onChange={setTab}
                            label={t("appointments.tabsLabel")}
                        />
                        <div role="tabpanel">
                            <QueryState
                                query={appointments}
                                isEmpty={(items) => byTab[tab](items).length === 0}
                                empty={<EmptyState icon={CalendarDays} title={t(`appointments.empty.${tab}`)} />}
                            >
                                {(items) => (
                                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                                        {byTab[tab](items).map((item) => (
                                            <AppointmentItem key={item._id} appointment={item} onCancel={setCancelling} />
                                        ))}
                                    </ul>
                                )}
                            </QueryState>
                        </div>
                    </div>
                </Card>
            </RequireProfile>

            {cancelling && <CancelDialog appointment={cancelling} onClose={() => setCancelling(null)} />}
        </div>
    );
};
