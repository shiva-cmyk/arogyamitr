import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import "./hospital.css";
import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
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

const LABELS = {
    PENDING: "Pending",
    CONFIRMED: "Confirmed",
    COMPLETED: "Completed",
    CANCELLED: "Cancelled",
    REJECTED: "Rejected",
};

// Changes the hospital is allowed to make from each status.
const ACTIONS = {
    PENDING: ["CONFIRMED", "REJECTED", "CANCELLED"],
    CONFIRMED: ["CANCELLED"],
};

const ACTION_COPY = {
    CONFIRMED: { button: "Confirm", variant: "primary" },
    REJECTED: { button: "Reject", variant: "secondary", title: "Reject this appointment request?", confirm: "Reject request" },
    CANCELLED: { button: "Cancel", variant: "ghost", title: "Cancel this appointment?", confirm: "Cancel appointment" },
};

const ChangeDialog = ({ appointment, status, onClose }) => {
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
            title={copy.title}
            confirmLabel={copy.confirm}
            pending={update.isPending}
            error={update.error}
            onConfirm={() => update.mutate()}
            onClose={onClose}
        >
            <p>
                <strong>{appointment.patientId?.userId?.name || "Patient"}</strong> with{" "}
                {appointment.doctorId?.userId?.name || "doctor"} on {formatDateTime(appointment.appointmentDate)}.
            </p>
            <p className="muted">The patient is notified and the slot is freed for others.</p>
            {status === "CANCELLED" && (
                <TextArea
                    label="Reason (optional)"
                    hint="Shared with the patient."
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
                    <div className="subtle">Cancelled: {appointment.cancellationReason}</div>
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
                                Confirm
                            </Button>
                        ) : (
                            <Button
                                key={status}
                                size="sm"
                                variant={ACTION_COPY[status].variant}
                                disabled={confirm.isPending}
                                onClick={() => onChange(appointment, status)}
                            >
                                {ACTION_COPY[status].button}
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
    const [tab, setTab] = useState("PENDING");
    const [change, setChange] = useState(null);

    const appointments = useQuery({
        queryKey: APPOINTMENTS_KEY,
        queryFn: () => api("/appointments/hospital"),
    });

    const all = appointments.data || [];
    const tabs = STATUSES.map((status) => {
        const count = all.filter((a) => a.status === status).length;
        return { value: status, label: count ? `${LABELS[status]} (${count})` : LABELS[status] };
    });

    return (
        <div className="stack hospital-page">
            <PageHeader
                title="Appointments"
                description="Confirm or decline appointment requests with doctors at your hospital."
            />
            <Card>
                <div className="stack">
                    <Tabs tabs={tabs} value={tab} onChange={setTab} label="Appointment status" />
                    {appointments.error?.status === 404 ? (
                        <EmptyState
                            icon={CalendarDays}
                            title="Create your hospital profile first"
                            action={<Link to="/hospital/profile">Go to profile</Link>}
                        />
                    ) : (
                        <QueryState
                            query={appointments}
                            isEmpty={(data) => !data.some((a) => a.status === tab)}
                            empty={<EmptyState icon={CalendarDays} title={`No ${LABELS[tab].toLowerCase()} appointments`} />}
                        >
                            {(data) => (
                                <div className="table-wrap">
                                    <table className="table">
                                        <thead>
                                            <tr>
                                                <th>When</th>
                                                <th>Patient</th>
                                                <th>Doctor</th>
                                                <th>Reason</th>
                                                <th>Status</th>
                                                <th><span className="visually-hidden">Actions</span></th>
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
