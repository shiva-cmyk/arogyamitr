import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck, CalendarX, Hospital, Video } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { formatCurrency, formatDateTime, formatTime, isoDate } from "../../lib/format";
import { Alert, Button, EmptyState, Modal, QueryState, TextArea } from "../../components/ui";
import { ProfileRequired } from "./PatientComponents";
import { fieldErrors, keys, useProfile } from "./patientData";

const DAYS_AHEAD = 14;

const dayLabel = (date, index) => {
    const day = new Date(`${date}T00:00:00`);
    if (index === 0) return { top: "Today", bottom: day.getDate() };
    if (index === 1) return { top: "Tomorrow", bottom: day.getDate() };
    return {
        top: day.toLocaleDateString("en-IN", { weekday: "short" }),
        bottom: `${day.getDate()} ${day.toLocaleDateString("en-IN", { month: "short" })}`,
    };
};

const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const DateChips = ({ value, onChange }) => {
    const dates = Array.from({ length: DAYS_AHEAD }, (_, i) => isoDate(i));

    return (
        <div
            role="group"
            aria-label="Choose a date"
            className="row"
            style={{ flexWrap: "nowrap", overflowX: "auto", paddingBottom: "var(--space-2)" }}
        >
            {dates.map((date, index) => {
                const label = dayLabel(date, index);
                return (
                    <button
                        key={date}
                        type="button"
                        className="slot"
                        aria-pressed={value === date}
                        onClick={() => onChange(date)}
                        style={{ minWidth: 76, flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center" }}
                    >
                        <span style={{ fontSize: "0.75rem", fontWeight: 500 }}>{label.top}</span>
                        <span>{label.bottom}</span>
                    </button>
                );
            })}
        </div>
    );
};

const MODES = [
    { value: "IN_PERSON", label: "In person", icon: Hospital, hint: "Visit the clinic" },
    { value: "VIDEO", label: "Video", icon: Video, hint: "From your phone or computer" },
];

// In person / Video, shown only when the doctor offers video.
const ModeChoice = ({ value, onChange }) => (
    <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>Consultation type</legend>
        <div className="slot-grid" role="radiogroup" aria-label="Consultation type" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            {MODES.map(({ value: mode, label, icon: Icon, hint }) => (
                <label key={mode} className="slot" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, cursor: "pointer", ...(value === mode ? { background: "var(--brand-600)", borderColor: "var(--brand-600)", color: "#fff" } : {}) }}>
                    <input
                        type="radio"
                        name="consultation-mode"
                        value={mode}
                        checked={value === mode}
                        onChange={() => onChange(mode)}
                        className="visually-hidden"
                    />
                    <span><Icon size={16} aria-hidden style={{ verticalAlign: "-3px" }} /> {label}</span>
                    <span style={{ fontSize: "0.75rem", fontWeight: 400 }}>{hint}</span>
                </label>
            ))}
        </div>
        {value === "VIDEO" && (
            <span className="subtle">
                You can join from the Appointments page 15 minutes before the time. You'll be asked to
                consent to the video consultation before joining.
            </span>
        )}
    </fieldset>
);

const BookingSuccess = ({ doctor, appointment, shared, onClose }) => (
    <div className="stack" style={{ alignItems: "center", textAlign: "center" }}>
        <CalendarCheck size={40} aria-hidden style={{ color: "var(--success-600)" }} />
        <h3>Appointment requested</h3>
        <p className="muted">
            {appointment.mode === "VIDEO" ? "Video consultation with " : ""}
            {doctor.name} at {doctor.hospital?.hospitalName} on{" "}
            <strong>{formatDateTime(appointment.appointmentDate)}</strong>. You'll get a
            notification when the doctor confirms.
        </p>
        {shared && (
            <p className="subtle">
                Your health records are shared with {doctor.name} for 30 days. You can stop
                this anytime in Privacy &amp; sharing.
            </p>
        )}
        <div className="row" style={{ justifyContent: "center" }}>
            <Button variant="secondary" onClick={onClose}>Close</Button>
            <Link className="btn btn-primary" to="/patient/appointments">View my appointments</Link>
        </div>
    </div>
);

export const BookingModal = ({ doctor, onClose }) => {
    const queryClient = useQueryClient();
    const profile = useProfile();
    const [date, setDate] = useState(() => isoDate(0));
    const [slot, setSlot] = useState(null);
    const [reason, setReason] = useState("");
    const [notes, setNotes] = useState("");
    const [shareRecords, setShareRecords] = useState(false);
    const [mode, setMode] = useState("IN_PERSON");
    const [reasonError, setReasonError] = useState(null);
    const [slotTaken, setSlotTaken] = useState(false);

    const slots = useQuery({
        queryKey: ["doctor-slots", doctor._id, date],
        queryFn: () => api(`/doctors/${doctor._id}/slots?date=${date}`),
        staleTime: 15000,
    });

    const book = useMutation({
        mutationFn: () =>
            api("/appointments", {
                method: "POST",
                body: {
                    doctorId: doctor._id,
                    hospitalId: doctor.hospital?._id,
                    appointmentDate: slot.startAt,
                    reason: reason.trim(),
                    notes: notes.trim() || undefined,
                    shareRecords,
                    ...(doctor.offersVideo ? { mode } : {}),
                },
            }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: keys.appointments });
            queryClient.invalidateQueries({ queryKey: ["doctor-slots", doctor._id] });
            if (shareRecords) queryClient.invalidateQueries({ queryKey: keys.consents });
        },
        onError: (error) => {
            if (error.status === 409) {
                setSlot(null);
                setSlotTaken(true);
                queryClient.invalidateQueries({ queryKey: ["doctor-slots", doctor._id, date] });
            }
        },
    });

    const chooseDate = (value) => {
        setDate(value);
        setSlot(null);
        setSlotTaken(false);
    };

    const submit = (event) => {
        event.preventDefault();
        if (reason.trim().length < 2) {
            setReasonError("Tell the doctor briefly why you'd like to see them");
            return;
        }
        setReasonError(null);
        setSlotTaken(false);
        book.mutate();
    };

    const errors = fieldErrors(book.error);
    const otherZone = slots.data?.timeZone && slots.data.timeZone !== browserTimeZone();

    if (book.isSuccess) {
        return (
            <Modal title={`Book with ${doctor.name}`} onClose={onClose}>
                <BookingSuccess doctor={doctor} appointment={book.data} shared={shareRecords} onClose={onClose} />
            </Modal>
        );
    }

    if (profile.isSuccess && !profile.data) {
        return (
            <Modal title={`Book with ${doctor.name}`} onClose={onClose}>
                <ProfileRequired what="appointment booking" />
            </Modal>
        );
    }

    return (
        <Modal
            title={`Book with ${doctor.name}`}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                    <Button type="submit" form="booking-form" loading={book.isPending} disabled={!slot}>
                        {slot ? `Request ${formatTime(slot.startAt)}` : "Pick a time"}
                    </Button>
                </>
            }
        >
            <form id="booking-form" className="stack" onSubmit={submit} noValidate>
                <p className="muted">
                    {doctor.specialization} · {doctor.hospital?.hospitalName}
                    {doctor.consultationFee ? ` · Fee ${formatCurrency(doctor.consultationFee)}` : ""}
                </p>

                {doctor.offersVideo && <ModeChoice value={mode} onChange={setMode} />}
                {errors.mode && <p className="error" role="alert" style={{ color: "var(--danger-600)" }}>{errors.mode}</p>}

                <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                    <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>Date</legend>
                    <DateChips value={date} onChange={chooseDate} />
                </fieldset>

                <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                    <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>Time</legend>
                    {slotTaken && (
                        <Alert tone="warning" title="That time was just taken">
                            Someone else booked it a moment ago. We've refreshed the list, please
                            pick another time.
                        </Alert>
                    )}
                    <QueryState
                        query={slots}
                        isEmpty={(data) => !data?.slots?.length}
                        empty={
                            <EmptyState
                                icon={CalendarX}
                                title="No free times on this day"
                                description="Try another date."
                            />
                        }
                    >
                        {(data) => (
                            <>
                                <div className="slot-grid" role="group" aria-label="Available times">
                                    {data.slots.map((item) => (
                                        <button
                                            key={item.startAt}
                                            type="button"
                                            className="slot"
                                            aria-pressed={slot?.startAt === item.startAt}
                                            onClick={() => {
                                                setSlot(item);
                                                setSlotTaken(false);
                                            }}
                                        >
                                            {formatTime(item.startAt)}
                                        </button>
                                    ))}
                                </div>
                                <span className="subtle">
                                    Times shown in your local time
                                    {otherZone ? ` (the clinic is in ${data.timeZone})` : ""}.{" "}
                                    {data.slotDurationMinutes ? `Each visit is about ${data.slotDurationMinutes} minutes.` : ""}
                                </span>
                            </>
                        )}
                    </QueryState>
                    {errors.appointmentDate && <p className="error" role="alert" style={{ color: "var(--danger-600)" }}>{errors.appointmentDate}</p>}
                </fieldset>

                <TextArea
                    label="Reason for visit"
                    required
                    maxLength={500}
                    placeholder="e.g. Follow-up for blood pressure"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    error={reasonError || errors.reason}
                />
                <TextArea
                    label="Notes for the doctor (optional)"
                    maxLength={1000}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    error={errors.notes}
                />

                <label className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap", cursor: "pointer" }}>
                    <input
                        type="checkbox"
                        checked={shareRecords}
                        onChange={(e) => setShareRecords(e.target.checked)}
                        style={{ marginTop: 4, width: 18, height: 18, flexShrink: 0 }}
                    />
                    <span>
                        Share my health records with {doctor.name} for this consultation (30 days,
                        you can revoke anytime).
                        <span className="subtle" style={{ display: "block" }}>
                            Includes your profile, reports, prescriptions and appointments.
                        </span>
                    </span>
                </label>

                {book.isError && book.error.status !== 409 && (
                    <Alert tone="danger" title="Couldn't book this appointment">
                        {book.error.message}
                    </Alert>
                )}
            </form>
        </Modal>
    );
};
