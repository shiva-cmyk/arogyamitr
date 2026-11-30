import { useState } from "react";
import { Check, Clock, Pause, Pencil, Pill, Play, Plus, SkipForward, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDate, formatNumber, formatTime } from "../../lib/format";
import { statusLabel } from "../../lib/labels";
import {
    Alert,
    Badge,
    Button,
    Card,
    EmptyState,
    MedicalDisclaimer,
    Modal,
    PageHeader,
    QueryState,
    Stat,
    Tabs,
    TextField,
} from "../../components/ui";
import { RequireProfile } from "./PatientComponents";
import { fieldErrors } from "./patientData";
import {
    DOSE_LABEL_KEY,
    DOSE_TONE,
    useAdherence,
    useMedicationMutation,
    useMedications,
} from "./careData";
import "./care.css";

// Schedule states with their own wording (care.json `medicines.status.*`).
const SCHEDULE_STATUSES = ["ACTIVE", "PAUSED", "PRESCRIPTION_CANCELLED", "PRESCRIPTION_COMPLETED"];

const percentText = (value) =>
    value === null || value === undefined ? "—" : formatNumber(Math.round(value) / 100, { style: "percent" });

// ---------- Today ----------

const DoseRow = ({ dose }) => {
    const { t } = useTranslation("care");
    const log = useMedicationMutation((status) =>
        api("/medications/doses", {
            method: "POST",
            body: { scheduleId: dose.scheduleId, scheduledFor: dose.scheduledFor, status },
        })
    );

    const open = dose.status === "DUE" || dose.status === "UPCOMING" || dose.status === "MISSED";
    const doseNames = { name: dose.name, time: dose.time };

    return (
        <li className={`dose dose-${dose.status.toLowerCase()}`}>
            <div className="dose-time">{dose.time}</div>
            <div className="stack-sm" style={{ gap: 4 }}>
                <div className="row-between">
                    <strong style={{ fontSize: "1.05rem" }}>{dose.name}</strong>
                    <Badge tone={DOSE_TONE[dose.status]}>{t(DOSE_LABEL_KEY[dose.status])}</Badge>
                </div>
                {(dose.dosage || dose.instructions) && (
                    <span className="muted">{[dose.dosage, dose.instructions].filter(Boolean).join(" · ")}</span>
                )}
                {dose.status === "TAKEN" && dose.takenAt && (
                    <span className="subtle">{t("medicines.dose.markedTakenAt", { time: formatTime(dose.takenAt) })}</span>
                )}
                {log.isError && <span className="error" role="alert">{log.error.message}</span>}
                {open ? (
                    <div className="dose-actions">
                        <Button
                            size="lg"
                            loading={log.isPending && log.variables === "TAKEN"}
                            disabled={log.isPending}
                            onClick={() => log.mutate("TAKEN")}
                            aria-label={t("medicines.dose.markTakenLabel", doseNames)}
                        >
                            <Check size={20} aria-hidden /> {t("medicines.dose.taken")}
                        </Button>
                        <Button
                            variant="secondary"
                            size="lg"
                            loading={log.isPending && log.variables === "SKIPPED"}
                            disabled={log.isPending}
                            onClick={() => log.mutate("SKIPPED")}
                            aria-label={t("medicines.dose.skipLabel", doseNames)}
                        >
                            <SkipForward size={20} aria-hidden /> {t("medicines.dose.skip")}
                        </Button>
                    </div>
                ) : (
                    <div>
                        <Button
                            variant="ghost"
                            size="sm"
                            disabled={log.isPending}
                            onClick={() => log.mutate(dose.status === "TAKEN" ? "SKIPPED" : "TAKEN")}
                        >
                            {dose.status === "TAKEN" ? t("medicines.dose.undoTaken") : t("medicines.dose.actuallyTaken")}
                        </Button>
                    </div>
                )}
            </div>
        </li>
    );
};

const TodayCard = ({ data }) => {
    const { t } = useTranslation("care");
    const { today, summary, nextDose } = data;

    return (
        <Card title={t("medicines.today.title", { date: formatDate(`${data.date}T12:00:00`) })}>
            {today.length === 0 ? (
                <EmptyState
                    icon={Pill}
                    title={t("medicines.today.emptyTitle")}
                    description={
                        nextDose
                            ? t("medicines.today.nextOn", {
                                  name: nextDose.name,
                                  date: formatDate(nextDose.scheduledFor),
                                  time: nextDose.time,
                              })
                            : t("medicines.today.addToGetReminders")
                    }
                />
            ) : (
                <div className="stack">
                    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))" }}>
                        <Stat label={t("medicines.today.taken")} value={`${summary.taken}/${summary.total}`} />
                        <Stat label={t("medicines.today.dueNow")} value={summary.due} />
                        <Stat label={t("medicines.today.missed")} value={summary.missed} />
                    </div>
                    <ul className="dose-list" aria-label={t("medicines.today.listLabel")}>
                        {today.map((dose) => (
                            <DoseRow key={`${dose.scheduleId}-${dose.scheduledFor}`} dose={dose} />
                        ))}
                    </ul>
                </div>
            )}
        </Card>
    );
};

// ---------- Adherence ----------

const Bar = ({ label, detail, value }) => {
    const { t } = useTranslation("care");
    const tone = value === null ? "" : value >= 80 ? "" : value >= 50 ? "bar-mid" : "bar-low";

    return (
        <li>
            <div className="bar-label">
                <span>{label}</span>
                <strong>{percentText(value)}</strong>
            </div>
            <div
                className="bar-track"
                role="meter"
                aria-label={t("adherence.meterLabel", { label })}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={value ?? 0}
                aria-valuetext={
                    detail
                        ? t("adherence.valueWithDetail", { percent: percentText(value), detail })
                        : percentText(value)
                }
            >
                <div className={`bar-fill ${tone}`} style={{ width: `${value ?? 0}%` }} />
            </div>
            {detail && <span className="subtle">{detail}</span>}
        </li>
    );
};

export const AdherenceView = ({ adherence }) => {
    const { t } = useTranslation("care");
    const { overall, medicines, daily } = adherence;

    if (!overall.due) {
        return <p className="subtle">{t("adherence.noneDue")}</p>;
    }

    return (
        <div className="stack">
            <div className="row" style={{ alignItems: "flex-end", gap: "var(--space-3)" }}>
                <span className="big-percent">{percentText(overall.percent)}</span>
                <span className="muted">
                    {t("adherence.overall", {
                        taken: overall.taken,
                        due: overall.due,
                        skipped: overall.skipped,
                        missed: overall.missed,
                    })}
                </span>
            </div>
            <ul className="bar-list" aria-label={t("adherence.byMedicine")}>
                {medicines.map((m) => (
                    <Bar
                        key={m.scheduleId}
                        label={`${m.name}${m.dosage ? ` ${m.dosage}` : ""}`}
                        value={m.percent}
                        detail={t("adherence.takenOfDue", { taken: m.taken, due: m.due })}
                    />
                ))}
            </ul>
            {daily.length > 1 && (
                <details>
                    <summary>{t("adherence.dayByDay")}</summary>
                    <ul className="bar-list" style={{ marginTop: "var(--space-3)" }}>
                        {[...daily].reverse().map((d) => (
                            <Bar
                                key={d.date}
                                label={formatDate(`${d.date}T12:00:00`)}
                                value={d.percent}
                                detail={t("adherence.ofDue", { taken: d.taken, due: d.due })}
                            />
                        ))}
                    </ul>
                </details>
            )}
        </div>
    );
};

const AdherenceCard = () => {
    const { t } = useTranslation("care");
    const [days, setDays] = useState(30);
    const adherence = useAdherence(days);

    return (
        <Card
            title={t("adherence.title")}
            actions={
                <Tabs
                    label={t("adherence.period")}
                    value={days}
                    onChange={setDays}
                    tabs={[7, 30].map((value) => ({ value, label: t("days", { count: value }) }))}
                />
            }
        >
            <QueryState query={adherence} isEmpty={(data) => !data}>
                {(data) => <AdherenceView adherence={data} />}
            </QueryState>
        </Card>
    );
};

// ---------- Schedule editor ----------

const TimesEditor = ({ times, onChange, error }) => {
    const { t } = useTranslation("care");
    const [draft, setDraft] = useState("08:00");

    return (
        <div className="field">
            <span id="times-label" style={{ fontWeight: 600 }}>{t("medicines.form.timesOfDay")}</span>
            <div className="time-chips" aria-labelledby="times-label">
                {times.map((time) => (
                    <span key={time} className="time-chip">
                        {time}
                        <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("medicines.form.removeTime", { time })}
                            onClick={() => onChange(times.filter((other) => other !== time))}
                        >
                            <X size={14} />
                        </Button>
                    </span>
                ))}
                {times.length === 0 && <span className="subtle">{t("medicines.form.noTimes")}</span>}
            </div>
            <div className="row" style={{ gap: "var(--space-2)" }}>
                <label htmlFor="new-time" className="visually-hidden">{t("medicines.form.newTime")}</label>
                <input id="new-time" type="time" className="input" style={{ width: "auto" }} value={draft} onChange={(e) => setDraft(e.target.value)} />
                <Button
                    variant="secondary"
                    size="sm"
                    disabled={!draft || times.includes(draft) || times.length >= 8}
                    onClick={() => onChange([...times, draft].sort())}
                >
                    <Plus size={16} aria-hidden /> {t("medicines.form.addTime")}
                </Button>
            </div>
            {error && <span className="error" role="alert">{error}</span>}
        </div>
    );
};

// "Prescribed by your doctor as "…" for "…"." with whichever parts exist.
const prescribedKey = (schedule) => {
    if (schedule.frequencyText && schedule.durationText) return "medicines.form.prescribedFrequencyDuration";
    if (schedule.frequencyText) return "medicines.form.prescribedFrequency";
    if (schedule.durationText) return "medicines.form.prescribedDuration";
    return "medicines.form.prescribed";
};

const ScheduleModal = ({ schedule, onClose }) => {
    const { t } = useTranslation("care");
    const editing = Boolean(schedule);
    const prescribed = schedule?.source?.kind === "PRESCRIPTION";
    const [form, setForm] = useState({
        name: schedule?.name || "",
        dosage: schedule?.dosage || "",
        instructions: schedule?.instructions || "",
        timesOfDay: schedule?.timesOfDay || ["09:00"],
        endDate: schedule?.endDate || "",
    });
    const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

    const save = useMedicationMutation(
        () => {
            const body = {
                instructions: form.instructions,
                timesOfDay: form.timesOfDay,
                endDate: form.endDate || null,
            };
            if (!prescribed) Object.assign(body, { name: form.name, dosage: form.dosage });

            return editing
                ? api(`/medications/${schedule._id}`, { method: "PUT", body })
                : api("/medications", { method: "POST", body });
        },
        { onSuccess: onClose }
    );
    const errors = fieldErrors(save.error);

    return (
        <Modal
            title={editing ? t("medicines.form.editTitle", { name: schedule.name }) : t("medicines.form.addTitle")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                    <Button loading={save.isPending} onClick={() => save.mutate()}>
                        {editing ? t("common:actions.saveChanges") : t("medicines.form.addButton")}
                    </Button>
                </>
            }
        >
            {save.isError && !Object.keys(errors).length && <Alert tone="danger">{save.error.message}</Alert>}
            {prescribed && (
                <p className="muted">
                    {t(prescribedKey(schedule), {
                        frequency: schedule.frequencyText,
                        duration: schedule.durationText,
                    })}
                </p>
            )}
            <TextField label={t("medicines.form.name")} value={form.name} onChange={set("name")} disabled={prescribed} error={errors.name} required />
            <TextField label={t("medicines.form.dose")} hint={t("medicines.form.doseHint")} value={form.dosage} onChange={set("dosage")} disabled={prescribed} error={errors.dosage} />
            <TextField label={t("medicines.form.instructions")} hint={t("medicines.form.instructionsHint")} value={form.instructions} onChange={set("instructions")} error={errors.instructions} />
            <TimesEditor times={form.timesOfDay} onChange={(timesOfDay) => setForm((f) => ({ ...f, timesOfDay }))} error={errors.timesOfDay} />
            <TextField label={t("medicines.form.lastDay")} type="date" value={form.endDate} onChange={set("endDate")} error={errors.endDate} />
        </Modal>
    );
};

const ScheduleRow = ({ schedule, onEdit }) => {
    const { t } = useTranslation("care");
    const [confirmDelete, setConfirmDelete] = useState(false);
    const toggle = useMedicationMutation(() =>
        api(`/medications/${schedule._id}`, { method: "PUT", body: { active: !schedule.active } })
    );
    const remove = useMedicationMutation(() => api(`/medications/${schedule._id}`, { method: "DELETE" }), {
        onSuccess: () => setConfirmDelete(false),
    });
    const stoppedByDoctor = !schedule.active && schedule.status !== "PAUSED";
    const startDate = formatDate(`${schedule.startDate}T12:00:00`);

    return (
        <li className="list-item" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: "var(--space-3)" }}>
            <div className="stack-sm" style={{ gap: 4, flex: 1, minWidth: 200 }}>
                <div className="row" style={{ gap: "var(--space-2)" }}>
                    <strong>{schedule.name}</strong>
                    {schedule.dosage && <span className="muted">{schedule.dosage}</span>}
                    <Badge tone={schedule.active ? "success" : stoppedByDoctor ? "danger" : "warning"}>
                        {SCHEDULE_STATUSES.includes(schedule.status)
                            ? t(`medicines.status.${schedule.status}`)
                            : statusLabel(schedule.status)}
                    </Badge>
                    {schedule.source?.kind === "PRESCRIPTION" && <Badge tone="brand">{t("medicines.prescribedBadge")}</Badge>}
                </div>
                <span className="row" style={{ gap: 6 }}>
                    <Clock size={14} aria-hidden /> {schedule.timesOfDay.join(", ")}
                    <span className="subtle">
                        {schedule.endDate
                            ? t("medicines.fromTo", { start: startDate, end: formatDate(`${schedule.endDate}T12:00:00`) })
                            : t("medicines.fromNoEnd", { start: startDate })}
                    </span>
                </span>
                {schedule.instructions && <span className="subtle">{schedule.instructions}</span>}
                {schedule.needsReview && (
                    <Alert tone="warning" title={t("medicines.review.title")}>
                        {t("medicines.review.text", {
                            frequency: schedule.frequencyText,
                            duration: schedule.durationText,
                        })}
                    </Alert>
                )}
                {(toggle.isError || remove.isError) && (
                    <span className="error" role="alert">{(toggle.error || remove.error).message}</span>
                )}
            </div>
            <div className="row" style={{ gap: "var(--space-2)" }}>
                <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onEdit(schedule)}
                    aria-label={t("medicines.editLabel", { name: schedule.name })}
                >
                    <Pencil size={16} aria-hidden /> {t("common:actions.edit")}
                </Button>
                {!stoppedByDoctor && (
                    <Button variant="secondary" size="sm" loading={toggle.isPending} onClick={() => toggle.mutate()}>
                        {schedule.active ? (
                            <><Pause size={16} aria-hidden /> {t("medicines.pause")}</>
                        ) : (
                            <><Play size={16} aria-hidden /> {t("medicines.resume")}</>
                        )}
                    </Button>
                )}
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmDelete(true)}
                    aria-label={t("medicines.deleteLabel", { name: schedule.name })}
                >
                    <Trash2 size={16} aria-hidden />
                </Button>
            </div>
            {confirmDelete && (
                <Modal
                    title={t("medicines.remove.title", { name: schedule.name })}
                    onClose={() => setConfirmDelete(false)}
                    footer={
                        <>
                            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                                {t("medicines.remove.keep")}
                            </Button>
                            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
                                {t("common:actions.remove")}
                            </Button>
                        </>
                    }
                >
                    <p>{t("medicines.remove.text")}</p>
                </Modal>
            )}
        </li>
    );
};

const SchedulesCard = ({ schedules }) => {
    const { t } = useTranslation("care");
    const [editing, setEditing] = useState(null); // schedule | "new" | null

    return (
        <Card
            title={t("medicines.list.title")}
            actions={
                <Button size="sm" onClick={() => setEditing("new")}>
                    <Plus size={16} aria-hidden /> {t("medicines.form.addButton")}
                </Button>
            }
        >
            {schedules.length === 0 ? (
                <EmptyState
                    icon={Pill}
                    title={t("medicines.list.emptyTitle")}
                    description={t("medicines.list.emptyText")}
                />
            ) : (
                <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                    {schedules.map((schedule) => (
                        <ScheduleRow key={schedule._id} schedule={schedule} onEdit={setEditing} />
                    ))}
                </ul>
            )}
            {editing && (
                <ScheduleModal schedule={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
            )}
        </Card>
    );
};

const UpcomingCard = ({ data }) => {
    const { t } = useTranslation("care");
    const later = data.today.filter((d) => d.status === "UPCOMING");
    const next = data.nextDose;

    return (
        <Card title={t("medicines.upcoming.title")}>
            {next ? (
                <div className="stack-sm">
                    <span className="muted">{t("medicines.upcoming.nextDose")}</span>
                    <strong style={{ fontSize: "1.2rem" }}>
                        {next.name} {next.dosage && <span className="muted">{next.dosage}</span>}
                    </strong>
                    <span>{t("medicines.upcoming.dateAt", { date: formatDate(next.scheduledFor), time: next.time })}</span>
                    {later.length > 1 && (
                        <span className="subtle">{t("medicines.upcoming.moreLater", { count: later.length })}</span>
                    )}
                </div>
            ) : (
                <p className="subtle">{t("medicines.upcoming.nothing")}</p>
            )}
        </Card>
    );
};

export const MedicinesPage = () => {
    const { t } = useTranslation("care");
    const medications = useMedications({ refetchInterval: 60000 });

    return (
        <div className="stack">
            <PageHeader title={t("medicines.title")} description={t("medicines.description")} />
            <RequireProfile what="medicines">
                <QueryState query={medications} isEmpty={(data) => !data}>
                    {(data) => (
                        <>
                            <div className="grid-2">
                                <TodayCard data={data} />
                                <div className="stack">
                                    <UpcomingCard data={data} />
                                    <AdherenceCard />
                                </div>
                            </div>
                            <SchedulesCard schedules={data.schedules} />
                        </>
                    )}
                </QueryState>
            </RequireProfile>
            <p className="disclaimer">{t("medicines.safety")}</p>
            <MedicalDisclaimer />
        </div>
    );
};
