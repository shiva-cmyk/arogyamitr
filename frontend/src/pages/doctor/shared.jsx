import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarX2, CheckCircle2, ClipboardPen, FileText, ShieldAlert, UserCog } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useSocketEvent } from "../../lib/useSocketEvent";
import { AppointmentConsultActions, ModeBadge } from "../../components/consult/AppointmentConsultActions";
import { formatDate, formatTime } from "../../lib/format";
import { roleLabel } from "../../lib/labels";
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
    const { t } = useTranslation("doctor");

    if (profile === null) {
        return (
            <Alert tone="warning" icon={UserCog} title={t("verification.setupTitle")}>
                <div className="stack-sm">
                    <span>{t("verification.setupBody")}</span>
                    {!compact && (
                        <span>
                            <Link to="/doctor/profile" className="btn btn-primary btn-sm">
                                {t("verification.createProfile")}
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
            <Alert tone="danger" icon={ShieldAlert} title={t("verification.rejectedTitle")}>
                <div className="stack-sm">
                    <span>
                        {profile.verificationNote
                            ? t("verification.rejectedBodyWithNote", { note: profile.verificationNote })
                            : t("verification.rejectedBody")}
                    </span>
                    <span>
                        <Link to="/doctor/profile" className="btn btn-secondary btn-sm">
                            {t("verification.reviewProfile")}
                        </Link>
                    </span>
                </div>
            </Alert>
        );
    }

    return (
        <Alert tone="warning" icon={AlertTriangle} title={t("verification.pendingTitle")}>
            {profile.verificationNote
                ? t("verification.pendingBodyWithNote", { note: profile.verificationNote })
                : t("verification.pendingBody")}
        </Alert>
    );
};

// Loads the profile once and only renders the page when it exists, since
// every doctor endpoint 404s without one.
export const ProfileGate = ({ children }) => {
    const { t } = useTranslation("doctor");
    const profile = useProfile();

    if (profile.isPending) return <Spinner />;
    if (profile.isError) return <ErrorState error={profile.error} onRetry={() => profile.refetch()} />;

    if (profile.data === null) {
        return (
            <div className="card">
                <EmptyState
                    icon={UserCog}
                    title={t("profileGate.title")}
                    description={t("profileGate.description")}
                    action={
                        <Link to="/doctor/profile" className="btn btn-primary">
                            {t("verification.createProfile")}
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

export const PatientSummary = ({ patient, name }) => {
    const { t } = useTranslation("doctor");

    return (
        <div className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
            <strong>{name || patientName(patient, t)}</strong>
            <span className="subtle">{patientFacts(patient, t).join(" · ") || t("patient.noProfileDetails")}</span>
        </div>
    );
};

// Text for each dialog lives under doctor:dialog.<key>.*
const DIALOGS = {
    REJECTED: { key: "reject", variant: "danger", field: "reason", required: true },
    CANCELLED: { key: "cancel", variant: "danger", field: "reason", required: true },
    COMPLETED: { key: "complete", variant: "primary", field: "notes", required: false },
};

// Reject / cancel / complete, with the follow-up prompt to prescribe.
export const AppointmentDialog = ({ appointment, action, canPrescribe, onClose }) => {
    const { t } = useTranslation("doctor");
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
                title={t("dialog.completed.title")}
                onClose={onClose}
                footer={
                    <>
                        <Button variant="secondary" onClick={onClose}>
                            {t("dialog.completed.later")}
                        </Button>
                        {canPrescribe && (
                            <Link
                                to={`/doctor/prescriptions/new?appointmentId=${appointment._id}`}
                                className="btn btn-primary"
                            >
                                <ClipboardPen size={18} aria-hidden /> {t("appointment.writePrescription")}
                            </Link>
                        )}
                    </>
                }
            >
                <Alert tone="success" icon={CheckCircle2}>
                    {t("dialog.completed.body", { name: patientName(appointment.patientId, t) })}
                </Alert>
                {canPrescribe ? (
                    <p>{t("dialog.completed.prescribeNow")}</p>
                ) : (
                    <p className="muted">{t("dialog.completed.prescribeAfterVerification")}</p>
                )}
            </Modal>
        );
    }

    const fieldError =
        mutation.error?.errors?.doctorNotes || mutation.error?.errors?.cancellationReason;

    return (
        <Modal title={t(`dialog.${config.key}.title`)} onClose={onClose}>
            <form className="stack" onSubmit={submit}>
                <div className="row-between">
                    <PatientSummary patient={appointment.patientId} />
                    <span className="subtle">
                        {t("appointment.dateTime", {
                            date: formatDate(appointment.appointmentDate),
                            time: formatTime(appointment.appointmentDate),
                        })}
                    </span>
                </div>
                <TextArea
                    label={t(`dialog.${config.key}.label`)}
                    hint={t(`dialog.${config.key}.hint`)}
                    value={text}
                    maxLength={action === "COMPLETED" ? 1000 : 500}
                    required={config.required}
                    autoFocus
                    onChange={(event) => setText(event.target.value)}
                    error={fieldError}
                />
                {mutation.error && !fieldError && (
                    <Alert tone="danger">{mutationMessage(mutation.error, t)}</Alert>
                )}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button variant="secondary" onClick={onClose}>
                        {t("common:actions.back")}
                    </Button>
                    <Button
                        type="submit"
                        variant={config.variant}
                        loading={mutation.isPending}
                        disabled={config.required && !text.trim()}
                    >
                        {t(`dialog.${config.key}.button`)}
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
    const { t } = useTranslation("doctor");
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
                        <span className="muted">{t("appointment.reasonLabel")} </span>
                        {appointment.reason}
                    </span>
                    {appointment.notes && (
                        <span className="subtle">{t("appointment.patientNote", { note: appointment.notes })}</span>
                    )}
                    {appointment.doctorNotes && status !== "PENDING" && (
                        <span className="subtle">{t("appointment.yourNotes", { note: appointment.doctorNotes })}</span>
                    )}
                    {appointment.cancellationReason && (
                        <span className="subtle">
                            {appointment.cancelledBy
                                ? t("appointment.cancelledBy", {
                                      who: roleLabel(appointment.cancelledBy),
                                      reason: appointment.cancellationReason,
                                  })
                                : t("appointment.reason", { reason: appointment.cancellationReason })}
                        </span>
                    )}
                </div>
            </div>

            <div className="dr-appt-actions">
                <AppointmentConsultActions
                    appointment={appointment}
                    callPath={`/doctor/appointments/${appointment._id}/consult`}
                    otherName={patientName(patient, t)}
                />
                {consented && patientIdValue && (
                    <Link to={`/doctor/patients/${patientIdValue}`} className="btn btn-ghost btn-sm">
                        <FileText size={16} aria-hidden /> {t("appointment.record")}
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
                            {t("common:actions.reject")}
                        </Button>
                        <Button size="sm" loading={confirming} onClick={() => onConfirm(appointment)}>
                            {t("common:actions.confirm")}
                        </Button>
                    </>
                )}
                {status === "CONFIRMED" && (
                    <>
                        <Button size="sm" variant="secondary" onClick={() => onAction(appointment, "CANCELLED")}>
                            {t("common:actions.cancel")}
                        </Button>
                        <Button size="sm" onClick={() => onAction(appointment, "COMPLETED")}>
                            {t("appointment.complete")}
                        </Button>
                    </>
                )}
                {status === "COMPLETED" &&
                    (prescribed ? (
                        <Badge tone="success">{t("appointment.prescribed")}</Badge>
                    ) : canPrescribe ? (
                        <Link
                            to={`/doctor/prescriptions/new?appointmentId=${appointment._id}`}
                            className="btn btn-secondary btn-sm"
                        >
                            <ClipboardPen size={16} aria-hidden /> {t("appointment.writePrescription")}
                        </Link>
                    ) : (
                        <Badge>{t("appointment.noPrescription")}</Badge>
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
    const { t } = useTranslation("doctor");
    const [dialog, setDialog] = useState(null);
    const confirm = useAppointmentStatus();
    const closeDialog = useCallback(() => setDialog(null), []);

    // The dialog stays mounted even if its appointment leaves this list
    // (e.g. completed from "Upcoming"), so the prescribe prompt still shows.
    return (
        <>
            {appointments.length === 0 &&
                (empty || <EmptyState icon={CalendarX2} title={t("appointment.nothingHere")} />)}
            {confirm.error && (
                <div style={{ marginBottom: "var(--space-3)" }}>
                    <Alert tone="danger">{mutationMessage(confirm.error, t)}</Alert>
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
