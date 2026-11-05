import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarX2, CheckCircle2, ClipboardPen, FileText, ShieldAlert, UserCog } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "../../lib/useSocketEvent";
import { AppointmentConsultActions, ModeBadge } from "../../components/consult/AppointmentConsultActions";
import { formatDate, formatTime } from "../../lib/format";
import {
    Alert,
    Badge,
    Button,
    EmptyState,
    ErrorState,
    Modal,
    Spinner,
    StatusBadge,
    TextArea,
} from "../../components/ui";
import {
    idOf,
    keys,
    mutationMessage,
    patientFacts,
    patientName,
    useAppointmentStatus,
    useProfile,
} from "./doctorData";

// Keeps doctor screens fresh when the server notifies us of changes.
const LiveRefresh = () => {
    const queryClient = useQueryClient();

    useSocketEvent("notification", (notification) => {
        const type = notification?.type || "";
        if (type.startsWith("APPOINTMENT_")) {
            queryClient.invalidateQueries({ queryKey: keys.appointments });
        }
        if (type === "RECORDS_SHARED") {
            queryClient.invalidateQueries({ queryKey: keys.patients });
        }
        if (type.startsWith("DOCTOR_")) {
            queryClient.invalidateQueries({ queryKey: keys.profile });
        }
    });

    return null;
};

// Verification status for the signed-in doctor. Renders nothing once verified.
export const VerificationBanner = ({ profile, compact }) => {
    if (profile === null) {
        return (
            <Alert tone="warning" icon={UserCog} title="Set up your profile to start practising">
                <div className="stack-sm">
                    <span>
                        Patients can find and book you once your profile is created and your hospital
                        verifies your registration.
                    </span>
                    {!compact && (
                        <span>
                            <Link to="/doctor/profile" className="btn btn-primary btn-sm">
                                Create profile
                            </Link>
                        </span>
                    )}
                </div>
            </Alert>
        );
    }

    if (!profile || profile.isVerified) return null;

    if (profile.verificationStatus === "REJECTED") {
        return (
            <Alert tone="danger" icon={ShieldAlert} title="Verification was not approved">
                <div className="stack-sm">
                    <span>
                        You can't receive bookings or write prescriptions.
                        {profile.verificationNote ? ` Reviewer's note: “${profile.verificationNote}”` : ""}
                    </span>
                    <span>
                        <Link to="/doctor/profile" className="btn btn-secondary btn-sm">
                            Review profile
                        </Link>
                    </span>
                </div>
            </Alert>
        );
    }

    return (
        <Alert tone="warning" icon={AlertTriangle} title="Verification pending">
            Your hospital is reviewing your licence. Until then patients can't book you and you
            can't write prescriptions.
            {profile.verificationNote ? ` Note: ${profile.verificationNote}` : ""}
        </Alert>
    );
};

// Loads the profile once and only renders the page when it exists, since
// every doctor endpoint 404s without one.
export const ProfileGate = ({ children }) => {
    const profile = useProfile();

    if (profile.isPending) return <Spinner />;
    if (profile.isError) return <ErrorState error={profile.error} onRetry={() => profile.refetch()} />;

    if (profile.data === null) {
        return (
            <div className="card">
                <EmptyState
                    icon={UserCog}
                    title="Create your profile first"
                    description="Add your hospital, licence and consultation hours. Your appointments, patients and prescriptions appear here after that."
                    action={
                        <Link to="/doctor/profile" className="btn btn-primary">
                            Create profile
                        </Link>
                    }
                />
            </div>
        );
    }

    return (
        <div className="dr-shrink">
            <LiveRefresh />
            {children(profile.data)}
        </div>
    );
};

export const PatientSummary = ({ patient, name }) => (
    <div className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
        <strong>{name || patientName(patient)}</strong>
        <span className="subtle">{patientFacts(patient).join(" · ") || "No profile details"}</span>
    </div>
);

const DIALOGS = {
    REJECTED: {
        title: "Reject request",
        button: "Reject request",
        variant: "danger",
        field: "reason",
        label: "Reason for the patient",
        hint: "Required. The patient sees this, e.g. “Not available that day, please book Thursday.”",
        required: true,
    },
    CANCELLED: {
        title: "Cancel appointment",
        button: "Cancel appointment",
        variant: "danger",
        field: "reason",
        label: "Reason for the patient",
        hint: "Required. The slot is released for other patients.",
        required: true,
    },
    COMPLETED: {
        title: "Complete consultation",
        button: "Mark completed",
        variant: "primary",
        field: "notes",
        label: "Consultation notes",
        hint: "Optional. Findings and advice, saved with the appointment.",
        required: false,
    },
};

// Reject / cancel / complete, with the follow-up prompt to prescribe.
export const AppointmentDialog = ({ appointment, action, canPrescribe, onClose }) => {
    const config = DIALOGS[action];
    const [text, setText] = useState("");
    const [done, setDone] = useState(false);
    const mutation = useAppointmentStatus({ onSuccess: () => setDone(true) });

    const submit = (event) => {
        event.preventDefault();
        const value = text.trim();
        const body = { id: appointment._id, status: action };

        if (action === "COMPLETED") {
            if (value) body.doctorNotes = value;
        } else {
            body.cancellationReason = value;
            // The API only stores cancellationReason for CANCELLED, so the
            // rejection reason is also kept as the doctor's note.
            if (action === "REJECTED") body.doctorNotes = value;
        }

        mutation.mutate(body);
    };

    if (done && action === "COMPLETED") {
        return (
            <Modal
                title="Consultation completed"
                onClose={onClose}
                footer={
                    <>
                        <Button variant="secondary" onClick={onClose}>
                            Later
                        </Button>
                        {canPrescribe && (
                            <Link
                                to={`/doctor/prescriptions/new?appointmentId=${appointment._id}`}
                                className="btn btn-primary"
                            >
                                <ClipboardPen size={18} aria-hidden /> Write prescription
                            </Link>
                        )}
                    </>
                }
            >
                <Alert tone="success" icon={CheckCircle2}>
                    {patientName(appointment.patientId)}'s appointment is marked completed.
                </Alert>
                {canPrescribe ? (
                    <p>Write the prescription now while the consultation is fresh?</p>
                ) : (
                    <p className="muted">Prescriptions can be written once your profile is verified.</p>
                )}
            </Modal>
        );
    }

    const fieldError =
        mutation.error?.errors?.doctorNotes || mutation.error?.errors?.cancellationReason;

    return (
        <Modal title={config.title} onClose={onClose}>
            <form className="stack" onSubmit={submit}>
                <div className="row-between">
                    <PatientSummary patient={appointment.patientId} />
                    <span className="subtle">
                        {formatDate(appointment.appointmentDate)}, {formatTime(appointment.appointmentDate)}
                    </span>
                </div>
                <TextArea
                    label={config.label}
                    hint={config.hint}
                    value={text}
                    maxLength={action === "COMPLETED" ? 1000 : 500}
                    required={config.required}
                    autoFocus
                    onChange={(event) => setText(event.target.value)}
                    error={fieldError}
                />
                {mutation.error && !fieldError && (
                    <Alert tone="danger">{mutationMessage(mutation.error)}</Alert>
                )}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button variant="secondary" onClick={onClose}>
                        Back
                    </Button>
                    <Button
                        type="submit"
                        variant={config.variant}
                        loading={mutation.isPending}
                        disabled={config.required && !text.trim()}
                    >
                        {config.button}
                    </Button>
                </div>
            </form>
        </Modal>
    );
};

// One appointment with the actions its status allows.
const AppointmentRow = ({
    appointment,
    showDate,
    prescribed,
    consented,
    canPrescribe,
    confirming,
    onConfirm,
    onAction,
}) => {
    const { status, patientId: patient } = appointment;
    const patientIdValue = idOf(patient);

    return (
        <li className="dr-appt">
            <div className="dr-appt-main">
                <div className="dr-appt-time">
                    {formatTime(appointment.appointmentDate)}
                    {showDate && <small>{formatDate(appointment.appointmentDate)}</small>}
                </div>
                <div className="stack-sm" style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: "var(--space-2)" }}>
                        <PatientSummary patient={patient} />
                        <StatusBadge status={status} />
                        <ModeBadge appointment={appointment} />
                    </div>
                    <span>
                        <span className="muted">Reason: </span>
                        {appointment.reason}
                    </span>
                    {appointment.notes && (
                        <span className="subtle">Patient's note: {appointment.notes}</span>
                    )}
                    {appointment.doctorNotes && status !== "PENDING" && (
                        <span className="subtle">Your notes: {appointment.doctorNotes}</span>
                    )}
                    {appointment.cancellationReason && (
                        <span className="subtle">
                            {appointment.cancelledBy ? `Cancelled by ${appointment.cancelledBy.toLowerCase()}: ` : "Reason: "}
                            {appointment.cancellationReason}
                        </span>
                    )}
                </div>
            </div>

            <div className="dr-appt-actions">
                <AppointmentConsultActions
                    appointment={appointment}
                    callPath={`/doctor/appointments/${appointment._id}/consult`}
                    otherName={patientName(patient)}
                />
                {consented && patientIdValue && (
                    <Link to={`/doctor/patients/${patientIdValue}`} className="btn btn-ghost btn-sm">
                        <FileText size={16} aria-hidden /> Record
                    </Link>
                )}
                {status === "PENDING" && (
                    <>
                        <Button
                            size="sm"
                            variant="secondary"
                            disabled={confirming}
                            onClick={() => onAction(appointment, "REJECTED")}
                        >
                            Reject
                        </Button>
                        <Button size="sm" loading={confirming} onClick={() => onConfirm(appointment)}>
                            Confirm
                        </Button>
                    </>
                )}
                {status === "CONFIRMED" && (
                    <>
                        <Button size="sm" variant="secondary" onClick={() => onAction(appointment, "CANCELLED")}>
                            Cancel
                        </Button>
                        <Button size="sm" onClick={() => onAction(appointment, "COMPLETED")}>
                            Complete
                        </Button>
                    </>
                )}
                {status === "COMPLETED" &&
                    (prescribed ? (
                        <Badge tone="success">Prescribed</Badge>
                    ) : canPrescribe ? (
                        <Link
                            to={`/doctor/prescriptions/new?appointmentId=${appointment._id}`}
                            className="btn btn-secondary btn-sm"
                        >
                            <ClipboardPen size={16} aria-hidden /> Write prescription
                        </Link>
                    ) : (
                        <Badge>No prescription</Badge>
                    ))}
            </div>
        </li>
    );
};

// A list of appointments with confirm / reject / complete / cancel wired up.
// `prescribedIds` and `consentedIds` are Sets of ids (optional).
export const AppointmentList = ({
    appointments,
    showDate,
    canPrescribe,
    prescribedIds,
    consentedIds,
    empty,
    label,
}) => {
    const [dialog, setDialog] = useState(null);
    const confirm = useAppointmentStatus();
    const closeDialog = useCallback(() => setDialog(null), []);

    // The dialog stays mounted even if its appointment leaves this list
    // (e.g. completed from "Upcoming"), so the prescribe prompt still shows.
    return (
        <>
            {appointments.length === 0 && (empty || <EmptyState icon={CalendarX2} title="Nothing here" />)}
            {confirm.error && (
                <div style={{ marginBottom: "var(--space-3)" }}>
                    <Alert tone="danger">{mutationMessage(confirm.error)}</Alert>
                </div>
            )}
            {appointments.length > 0 && (
                <ul aria-label={label} style={{ listStyle: "none", margin: 0, padding: 0 }}>
                    {appointments.map((appointment) => (
                        <AppointmentRow
                            key={appointment._id}
                            appointment={appointment}
                            showDate={showDate}
                            canPrescribe={canPrescribe}
                            prescribed={prescribedIds?.has(appointment._id)}
                            consented={consentedIds?.has(idOf(appointment.patientId))}
                            confirming={confirm.isPending && confirm.variables?.id === appointment._id}
                            onConfirm={(item) => confirm.mutate({ id: item._id, status: "CONFIRMED" })}
                            onAction={(item, action) => {
                                confirm.reset();
                                setDialog({ appointment: item, action });
                            }}
                        />
                    ))}
                </ul>
            )}
            {dialog && (
                <AppointmentDialog
                    appointment={dialog.appointment}
                    action={dialog.action}
                    canPrescribe={canPrescribe}
                    onClose={closeDialog}
                />
            )}
        </>
    );
};
