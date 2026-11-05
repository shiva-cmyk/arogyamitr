import { useState } from "react";
import { Check, Clock, Pause, Pencil, Pill, Play, Plus, SkipForward, Trash2, X } from "lucide-react";

import { api } from "../../lib/api";
import { formatDate, formatTime } from "../../lib/format";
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
    DOSE_LABEL,
    DOSE_TONE,
    useAdherence,
    useMedicationMutation,
    useMedications,
} from "./careData";
import "./care.css";

const STATUS_TEXT = {
    ACTIVE: "Active",
    PAUSED: "Paused",
    PRESCRIPTION_CANCELLED: "Stopped by doctor",
    PRESCRIPTION_COMPLETED: "Course completed",
};

const percentText = (value) => (value === null || value === undefined ? "—" : `${Math.round(value)}%`);

// ---------- Today ----------

const DoseRow = ({ dose }) => {
    const log = useMedicationMutation((status) =>
        api("/medications/doses", {
            method: "POST",
            body: { scheduleId: dose.scheduleId, scheduledFor: dose.scheduledFor, status },
        })
    );

    const open = dose.status === "DUE" || dose.status === "UPCOMING" || dose.status === "MISSED";
    const label = `${dose.name} at ${dose.time}`;

    return (
        <li className={`dose dose-${dose.status.toLowerCase()}`}>
            <div className="dose-time">{dose.time}</div>
            <div className="stack-sm" style={{ gap: 4 }}>
                <div className="row-between">
                    <strong style={{ fontSize: "1.05rem" }}>{dose.name}</strong>
                    <Badge tone={DOSE_TONE[dose.status]}>{DOSE_LABEL[dose.status]}</Badge>
                </div>
                {(dose.dosage || dose.instructions) && (
                    <span className="muted">{[dose.dosage, dose.instructions].filter(Boolean).join(" · ")}</span>
                )}
                {dose.status === "TAKEN" && dose.takenAt && (
                    <span className="subtle">Marked taken at {formatTime(dose.takenAt)}</span>
                )}
                {log.isError && <span className="error" role="alert">{log.error.message}</span>}
                {open ? (
                    <div className="dose-actions">
                        <Button
                            size="lg"
                            loading={log.isPending && log.variables === "TAKEN"}
                            disabled={log.isPending}
                            onClick={() => log.mutate("TAKEN")}
                            aria-label={`Mark ${label} as taken`}
                        >
                            <Check size={20} aria-hidden /> Taken
                        </Button>
                        <Button
                            variant="secondary"
                            size="lg"
                            loading={log.isPending && log.variables === "SKIPPED"}
                            disabled={log.isPending}
                            onClick={() => log.mutate("SKIPPED")}
                            aria-label={`Skip ${label}`}
                        >
                            <SkipForward size={20} aria-hidden /> Skip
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
                            {dose.status === "TAKEN" ? "Undo: mark skipped" : "Actually taken"}
                        </Button>
                    </div>
                )}
            </div>
        </li>
    );
};

const TodayCard = ({ data }) => {
    const { today, summary, nextDose } = data;

    return (
        <Card title={`Today · ${formatDate(`${data.date}T12:00:00`)}`}>
            {today.length === 0 ? (
                <EmptyState
                    icon={Pill}
                    title="No doses today"
                    description={nextDose ? `Next: ${nextDose.name} on ${formatDate(nextDose.scheduledFor)} at ${nextDose.time}.` : "Add a medicine to get reminders."}
                />
            ) : (
                <div className="stack">
                    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))" }}>
                        <Stat label="Taken" value={`${summary.taken}/${summary.total}`} />
                        <Stat label="Due now" value={summary.due} />
                        <Stat label="Missed" value={summary.missed} />
                    </div>
                    <ul className="dose-list" aria-label="Today's doses">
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
                aria-label={`${label} adherence`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={value ?? 0}
                aria-valuetext={`${percentText(value)}${detail ? `, ${detail}` : ""}`}
            >
                <div className={`bar-fill ${tone}`} style={{ width: `${value ?? 0}%` }} />
            </div>
            {detail && <span className="subtle">{detail}</span>}
        </li>
    );
};

export const AdherenceView = ({ adherence }) => {
    const { overall, medicines, daily } = adherence;

    if (!overall.due) {
        return <p className="subtle">No doses were due in this period yet.</p>;
    }

    return (
        <div className="stack">
            <div className="row" style={{ alignItems: "flex-end", gap: "var(--space-3)" }}>
                <span className="big-percent">{percentText(overall.percent)}</span>
                <span className="muted">
                    of due doses taken ({overall.taken} of {overall.due}; {overall.skipped} skipped, {overall.missed} missed)
                </span>
            </div>
            <ul className="bar-list" aria-label="Adherence by medicine">
                {medicines.map((m) => (
                    <Bar
                        key={m.scheduleId}
                        label={`${m.name}${m.dosage ? ` ${m.dosage}` : ""}`}
                        value={m.percent}
                        detail={`${m.taken} of ${m.due} taken`}
                    />
                ))}
            </ul>
            {daily.length > 1 && (
                <details>
                    <summary>Day by day</summary>
                    <ul className="bar-list" style={{ marginTop: "var(--space-3)" }}>
                        {[...daily].reverse().map((d) => (
                            <Bar key={d.date} label={formatDate(`${d.date}T12:00:00`)} value={d.percent} detail={`${d.taken} of ${d.due}`} />
                        ))}
                    </ul>
                </details>
            )}
        </div>
    );
};

const AdherenceCard = () => {
    const [days, setDays] = useState(30);
    const adherence = useAdherence(days);

    return (
        <Card
            title="How you're doing"
            actions={
                <Tabs
                    label="Period"
                    value={days}
                    onChange={setDays}
                    tabs={[
                        { value: 7, label: "7 days" },
                        { value: 30, label: "30 days" },
                    ]}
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
    const [draft, setDraft] = useState("08:00");

    return (
        <div className="field">
            <span id="times-label" style={{ fontWeight: 600 }}>Times of day</span>
            <div className="time-chips" aria-labelledby="times-label">
                {times.map((time) => (
                    <span key={time} className="time-chip">
                        {time}
                        <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Remove ${time}`}
                            onClick={() => onChange(times.filter((t) => t !== time))}
                        >
                            <X size={14} />
                        </Button>
                    </span>
                ))}
                {times.length === 0 && <span className="subtle">No times yet</span>}
            </div>
            <div className="row" style={{ gap: "var(--space-2)" }}>
                <label htmlFor="new-time" className="visually-hidden">New time</label>
                <input id="new-time" type="time" className="input" style={{ width: "auto" }} value={draft} onChange={(e) => setDraft(e.target.value)} />
                <Button
                    variant="secondary"
                    size="sm"
                    disabled={!draft || times.includes(draft) || times.length >= 8}
                    onClick={() => onChange([...times, draft].sort())}
                >
                    <Plus size={16} aria-hidden /> Add time
                </Button>
            </div>
            {error && <span className="error" role="alert">{error}</span>}
        </div>
    );
};

const ScheduleModal = ({ schedule, onClose }) => {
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
            title={editing ? `Edit ${schedule.name}` : "Add a medicine"}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                    <Button loading={save.isPending} onClick={() => save.mutate()}>
                        {editing ? "Save changes" : "Add medicine"}
                    </Button>
                </>
            }
        >
            {save.isError && !Object.keys(errors).length && <Alert tone="danger">{save.error.message}</Alert>}
            {prescribed && (
                <p className="muted">
                    Prescribed by your doctor{schedule.frequencyText ? ` as "${schedule.frequencyText}"` : ""}
                    {schedule.durationText ? ` for "${schedule.durationText}"` : ""}. Only your doctor can change the medicine or dose.
                </p>
            )}
            <TextField label="Medicine name" value={form.name} onChange={set("name")} disabled={prescribed} error={errors.name} required />
            <TextField label="Dose" hint="e.g. 1 tablet, 500 mg" value={form.dosage} onChange={set("dosage")} disabled={prescribed} error={errors.dosage} />
            <TextField label="Instructions" hint="e.g. after food" value={form.instructions} onChange={set("instructions")} error={errors.instructions} />
            <TimesEditor times={form.timesOfDay} onChange={(timesOfDay) => setForm((f) => ({ ...f, timesOfDay }))} error={errors.timesOfDay} />
            <TextField label="Last day (optional)" type="date" value={form.endDate} onChange={set("endDate")} error={errors.endDate} />
        </Modal>
    );
};

const ScheduleRow = ({ schedule, onEdit }) => {
    const [confirmDelete, setConfirmDelete] = useState(false);
    const toggle = useMedicationMutation(() =>
        api(`/medications/${schedule._id}`, { method: "PUT", body: { active: !schedule.active } })
    );
    const remove = useMedicationMutation(() => api(`/medications/${schedule._id}`, { method: "DELETE" }), {
        onSuccess: () => setConfirmDelete(false),
    });
    const stoppedByDoctor = !schedule.active && schedule.status !== "PAUSED";

    return (
        <li className="list-item" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: "var(--space-3)" }}>
            <div className="stack-sm" style={{ gap: 4, flex: 1, minWidth: 200 }}>
                <div className="row" style={{ gap: "var(--space-2)" }}>
                    <strong>{schedule.name}</strong>
                    {schedule.dosage && <span className="muted">{schedule.dosage}</span>}
                    <Badge tone={schedule.active ? "success" : stoppedByDoctor ? "danger" : "warning"}>
                        {STATUS_TEXT[schedule.status] || schedule.status}
                    </Badge>
                    {schedule.source?.kind === "PRESCRIPTION" && <Badge tone="brand">Prescribed</Badge>}
                </div>
                <span className="row" style={{ gap: 6 }}>
                    <Clock size={14} aria-hidden /> {schedule.timesOfDay.join(", ")}
                    <span className="subtle">
                        · from {formatDate(`${schedule.startDate}T12:00:00`)}
                        {schedule.endDate ? ` to ${formatDate(`${schedule.endDate}T12:00:00`)}` : ", no end date"}
                    </span>
                </span>
                {schedule.instructions && <span className="subtle">{schedule.instructions}</span>}
                {schedule.needsReview && (
                    <Alert tone="warning" title="Please check this schedule">
                        We couldn't read "{schedule.frequencyText}" / "{schedule.durationText}" exactly, so we used sensible defaults.
                        Edit it to match what your doctor said.
                    </Alert>
                )}
                {(toggle.isError || remove.isError) && (
                    <span className="error" role="alert">{(toggle.error || remove.error).message}</span>
                )}
            </div>
            <div className="row" style={{ gap: "var(--space-2)" }}>
                <Button variant="secondary" size="sm" onClick={() => onEdit(schedule)} aria-label={`Edit ${schedule.name}`}>
                    <Pencil size={16} aria-hidden /> Edit
                </Button>
                {!stoppedByDoctor && (
                    <Button variant="secondary" size="sm" loading={toggle.isPending} onClick={() => toggle.mutate()}>
                        {schedule.active ? <><Pause size={16} aria-hidden /> Pause</> : <><Play size={16} aria-hidden /> Resume</>}
                    </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} aria-label={`Delete ${schedule.name}`}>
                    <Trash2 size={16} aria-hidden />
                </Button>
            </div>
            {confirmDelete && (
                <Modal
                    title={`Remove ${schedule.name}?`}
                    onClose={() => setConfirmDelete(false)}
                    footer={
                        <>
                            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>Keep it</Button>
                            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>Remove</Button>
                        </>
                    }
                >
                    <p>Reminders stop. Your past doses stay in your adherence history.</p>
                </Modal>
            )}
        </li>
    );
};

const SchedulesCard = ({ schedules }) => {
    const [editing, setEditing] = useState(null); // schedule | "new" | null

    return (
        <Card
            title="My medicines"
            actions={
                <Button size="sm" onClick={() => setEditing("new")}>
                    <Plus size={16} aria-hidden /> Add medicine
                </Button>
            }
        >
            {schedules.length === 0 ? (
                <EmptyState
                    icon={Pill}
                    title="No medicines yet"
                    description="Medicines your doctor prescribes appear here automatically. You can also add your own."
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
    const later = data.today.filter((d) => d.status === "UPCOMING");
    const next = data.nextDose;

    return (
        <Card title="Coming up">
            {next ? (
                <div className="stack-sm">
                    <span className="muted">Next dose</span>
                    <strong style={{ fontSize: "1.2rem" }}>
                        {next.name} {next.dosage && <span className="muted">{next.dosage}</span>}
                    </strong>
                    <span>
                        {formatDate(next.scheduledFor)} at {next.time}
                    </span>
                    {later.length > 1 && <span className="subtle">{later.length} more doses later today.</span>}
                </div>
            ) : (
                <p className="subtle">Nothing scheduled.</p>
            )}
        </Card>
    );
};

export const MedicinesPage = () => {
    const medications = useMedications({ refetchInterval: 60000 });

    return (
        <div className="stack">
            <PageHeader
                title="Medicines"
                description="Today's doses, reminders and how regularly you've taken them."
            />
            <RequireProfile what="medicine reminders">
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
            <p className="disclaimer">
                Reminders help you stay on track. Never stop or change a medicine without talking to your doctor.
            </p>
            <MedicalDisclaimer />
        </div>
    );
};
