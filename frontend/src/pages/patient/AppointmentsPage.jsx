import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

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

const TABS = [
    { value: "upcoming", label: "Upcoming" },
    { value: "past", label: "Past" },
    { value: "cancelled", label: "Cancelled" },
];

const byTab = {
    upcoming: (items) => items.filter(isUpcomingAppointment),
    past: (items) =>
        items
            .filter((item) => !isUpcomingAppointment(item) && !isCancelledAppointment(item))
            .reverse(),
    cancelled: (items) => items.filter(isCancelledAppointment).reverse(),
};

const EMPTY_TEXT = {
    upcoming: "No upcoming appointments",
    past: "No past appointments",
    cancelled: "No cancelled appointments",
};

const STATUS_HELP = {
    PENDING: "Waiting for the doctor to confirm",
    CONFIRMED: "Confirmed by the doctor",
    REJECTED: "The doctor couldn't take this appointment",
};

const CancelDialog = ({ appointment, onClose }) => {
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
            title="Cancel appointment?"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Keep appointment</Button>
                    <Button
                        variant="danger"
                        loading={cancel.isPending}
                        disabled={reason.trim().length < 2}
                        onClick={() => cancel.mutate()}
                    >
                        Cancel appointment
                    </Button>
                </>
            }
        >
            <p>
                {doctorName(appointment.doctorId)} on{" "}
                <strong>{formatDateTime(appointment.appointmentDate)}</strong>. The time will be
                released for other patients. This can't be undone.
            </p>
            <TextArea
                label="Reason"
                hint="Shared with the doctor."
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                error={fieldErrors(cancel.error).cancellationReason}
            />
            {cancel.isError && !fieldErrors(cancel.error).cancellationReason && (
                <Alert tone="danger" title="Couldn't cancel">{cancel.error.message}</Alert>
            )}
        </Modal>
    );
};

const AppointmentItem = ({ appointment, onCancel }) => {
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
                {appointment.reason && <span className="muted">Reason: {appointment.reason}</span>}
                {appointment.doctorNotes && <span className="muted">Doctor's note: {appointment.doctorNotes}</span>}
                {appointment.cancellationReason && (
                    <span className="muted">
                        {appointment.cancelledBy === "PATIENT" ? "You cancelled" : "Cancelled"}:{" "}
                        {appointment.cancellationReason}
                    </span>
                )}
                {STATUS_HELP[appointment.status] && (
                    <span className="subtle">{STATUS_HELP[appointment.status]}</span>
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
                        Cancel
                    </Button>
                )}
            </div>
        </li>
    );
};

export const AppointmentsPage = () => {
    const appointments = useAppointments();
    const [tab, setTab] = useState("upcoming");
    const [cancelling, setCancelling] = useState(null);

    return (
        <div className="stack">
            <PageHeader
                title="Appointments"
                description="Your bookings with doctors."
                actions={<Link className="btn btn-primary" to="/patient/doctors">Book new</Link>}
            />
            <RequireProfile what="appointments">
                <Card>
                    <div className="stack">
                        <Tabs tabs={TABS} value={tab} onChange={setTab} label="Appointment list" />
                        <div role="tabpanel">
                            <QueryState
                                query={appointments}
                                isEmpty={(items) => byTab[tab](items).length === 0}
                                empty={<EmptyState icon={CalendarDays} title={EMPTY_TEXT[tab]} />}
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
