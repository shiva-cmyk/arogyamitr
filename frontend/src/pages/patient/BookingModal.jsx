import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck, CalendarX, Hospital, Video } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatCurrency, formatDateParts, formatDateTime, formatTime, isoDate } from "../../lib/format";
import { Alert, Button, EmptyState, Modal, QueryState, TextArea } from "../../components/ui";
import { ProfileRequired } from "./PatientComponents";
import { fieldErrors, keys, useProfile } from "./patientData";

const DAYS_AHEAD = 14;

const dayLabel = (t, date, index) => {
    const day = new Date(`${date}T00:00:00`);
    if (index === 0) return { top: t("booking.today"), bottom: day.getDate() };
    if (index === 1) return { top: t("booking.tomorrow"), bottom: day.getDate() };
    return {
        top: formatDateParts(day, { weekday: "short" }),
        bottom: formatDateParts(day, { day: "numeric", month: "short" }),
    };
};

const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const DateChips = ({ value, onChange }) => {
    const { t } = useTranslation("patient");
    const dates = Array.from({ length: DAYS_AHEAD }, (_, i) => isoDate(i));

    return (
        <div
            role="group"
            aria-label={t("booking.chooseDate")}
            className="row"
            style={{ flexWrap: "nowrap", overflowX: "auto", paddingBottom: "var(--space-2)" }}
        >
            {dates.map((date, index) => {
                const label = dayLabel(t, date, index);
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

// Labels and hints live under `patient:booking.modes.<value>`.
const MODES = [
    { value: "IN_PERSON", icon: Hospital },
    { value: "VIDEO", icon: Video },
];

// In person / Video, shown only when the doctor offers video.
const ModeChoice = ({ value, onChange }) => {
    const { t } = useTranslation("patient");

    return (
        <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>{t("booking.consultationType")}</legend>
            <div className="slot-grid" role="radiogroup" aria-label={t("booking.consultationType")} style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                {MODES.map(({ value: mode, icon: Icon }) => (
                    <label key={mode} className="slot" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, cursor: "pointer", ...(value === mode ? { background: "var(--brand-600)", borderColor: "var(--brand-600)", color: "#fff" } : {}) }}>
                        <input
                            type="radio"
                            name="consultation-mode"
                            value={mode}
                            checked={value === mode}
                            onChange={() => onChange(mode)}
                            className="visually-hidden"
                        />
                        <span><Icon size={16} aria-hidden style={{ verticalAlign: "-3px" }} /> {t(`booking.modes.${mode}.label`)}</span>
                        <span style={{ fontSize: "0.75rem", fontWeight: 400 }}>{t(`booking.modes.${mode}.hint`)}</span>
                    </label>
                ))}
            </div>
            {value === "VIDEO" && (
                <span className="subtle">{t("booking.videoNote")}</span>
            )}
        </fieldset>
    );
};

const BookingSuccess = ({ doctor, appointment, shared, onClose }) => {
    const { t } = useTranslation("patient");

    return (
        <div className="stack" style={{ alignItems: "center", textAlign: "center" }}>
            <CalendarCheck size={40} aria-hidden style={{ color: "var(--success-600)" }} />
            <h3>{t("booking.success.title")}</h3>
            <p className="muted">
                <Trans
                    t={t}
                    i18nKey={appointment.mode === "VIDEO" ? "booking.success.bodyVideo" : "booking.success.body"}
                    values={{
                        doctor: doctor.name,
                        hospital: doctor.hospital?.hospitalName || "",
                        date: formatDateTime(appointment.appointmentDate),
                    }}
                    components={{ strong: <strong /> }}
                />
            </p>
            {shared && <p className="subtle">{t("booking.success.shared", { doctor: doctor.name })}</p>}
            <div className="row" style={{ justifyContent: "center" }}>
                <Button variant="secondary" onClick={onClose}>{t("common:actions.close")}</Button>
                <Link className="btn btn-primary" to="/patient/appointments">{t("booking.success.viewAppointments")}</Link>
            </div>
        </div>
    );
};

export const BookingModal = ({ doctor, onClose }) => {
    const { t } = useTranslation("patient");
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
            setReasonError(t("booking.reasonError"));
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
            <Modal title={t("booking.title", { doctor: doctor.name })} onClose={onClose}>
                <BookingSuccess doctor={doctor} appointment={book.data} shared={shareRecords} onClose={onClose} />
            </Modal>
        );
    }

    if (profile.isSuccess && !profile.data) {
        return (
            <Modal title={t("booking.title", { doctor: doctor.name })} onClose={onClose}>
                <ProfileRequired what="booking" />
            </Modal>
        );
    }

    return (
        <Modal
            title={t("booking.title", { doctor: doctor.name })}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                    <Button type="submit" form="booking-form" loading={book.isPending} disabled={!slot}>
                        {slot ? t("booking.requestTime", { time: formatTime(slot.startAt) }) : t("booking.pickTime")}
                    </Button>
                </>
            }
        >
            <form id="booking-form" className="stack" onSubmit={submit} noValidate>
                <p className="muted">
                    {doctor.specialization} · {doctor.hospital?.hospitalName}
                    {doctor.consultationFee ? ` · ${t("booking.fee", { fee: formatCurrency(doctor.consultationFee) })}` : ""}
                </p>

                {doctor.offersVideo && <ModeChoice value={mode} onChange={setMode} />}
                {errors.mode && <p className="error" role="alert" style={{ color: "var(--danger-600)" }}>{errors.mode}</p>}

                <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                    <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>{t("booking.date")}</legend>
                    <DateChips value={date} onChange={chooseDate} />
                </fieldset>

                <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                    <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>{t("booking.time")}</legend>
                    {slotTaken && (
                        <Alert tone="warning" title={t("booking.slotTaken.title")}>
                            {t("booking.slotTaken.body")}
                        </Alert>
                    )}
                    <QueryState
                        query={slots}
                        isEmpty={(data) => !data?.slots?.length}
                        empty={
                            <EmptyState
                                icon={CalendarX}
                                title={t("booking.noSlots.title")}
                                description={t("booking.noSlots.body")}
                            />
                        }
                    >
                        {(data) => (
                            <>
                                <div className="slot-grid" role="group" aria-label={t("booking.availableTimes")}>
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
                                    {otherZone
                                        ? t("booking.localTimeOtherZone", { zone: data.timeZone })
                                        : t("booking.localTime")}{" "}
                                    {data.slotDurationMinutes
                                        ? t("booking.visitLength", { count: data.slotDurationMinutes })
                                        : ""}
                                </span>
                            </>
                        )}
                    </QueryState>
                    {errors.appointmentDate && <p className="error" role="alert" style={{ color: "var(--danger-600)" }}>{errors.appointmentDate}</p>}
                </fieldset>

                <TextArea
                    label={t("booking.reasonLabel")}
                    required
                    maxLength={500}
                    placeholder={t("booking.reasonPlaceholder")}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    error={reasonError || errors.reason}
                />
                <TextArea
                    label={t("booking.notesLabel")}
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
                        {t("booking.shareRecords", { doctor: doctor.name })}
                        <span className="subtle" style={{ display: "block" }}>
                            {t("booking.shareIncludes")}
                        </span>
                    </span>
                </label>

                {book.isError && book.error.status !== 409 && (
                    <Alert tone="danger" title={t("booking.failed")}>
                        {book.error.message}
                    </Alert>
                )}
            </form>
        </Modal>
    );
};
