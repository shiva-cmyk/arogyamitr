import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ClipboardPen, Eye, Info, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate, formatTime } from "../../lib/format";
import { statusLabel } from "../../lib/labels";
import {
    Alert,
    Badge,
    Button,
    Card,
    EmptyState,
    PageHeader,
    QueryState,
    Select,
    TextArea,
    TextField,
} from "../../components/ui";
import { PatientSummary, ProfileGate, VerificationBanner } from "./shared";
import {
    byDateDesc,
    idOf,
    keys,
    prescriberLine,
    patientFacts,
    patientName,
    useAppointments,
    usePatients,
    usePrescriptions,
} from "./doctorData";

// Suggestions offered while typing; the doctor's text is saved as entered.
// Keys under doctor:rx.suggest.*; dosing patterns like "1-0-1" are universal.
const FREQUENCY_KEYS = ["od", "bd", "tds", "qid", "hs", "sos"];
const FREQUENCY_PATTERNS = ["1-0-1", "1-1-1", "1-0-0", "0-0-1"];

const SuggestionOption = ({ t, k }) => {
    const value = t(k, { lng: "en" });
    const local = t(k);
    return <option value={value} label={local !== value ? local : undefined} />;
};
const DURATION_KEYS = ["d3", "d5", "d7", "d10", "d14", "m1", "m3", "untilReview"];
const ROUTE_KEYS = [
    "oral",
    "topical",
    "inhalation",
    "sublingual",
    "eyeDrops",
    "earDrops",
    "nasal",
    "intramuscular",
    "intravenous",
    "subcutaneous",
];

let rowKey = 0;
const emptyMedicine = () => ({
    key: ++rowKey,
    name: "",
    dosage: "",
    frequency: "",
    duration: "",
    route: "",
    instructions: "",
    drugList: "O",
});

// Telemedicine Practice Guidelines 2020 drug lists. Enforced by the API
// for video consultations. Labels under doctor:rx.drugLists.*
const DRUG_LISTS = ["O", "A", "B", "PROHIBITED"];

// Mirrors prescription.validation.js so most mistakes never reach the API.
const validate = (form, t) => {
    const errors = {};
    if (form.diagnosis.trim().length < 2) errors.diagnosis = t("rx.errors.diagnosisRequired");
    if (form.medicines.length === 0) errors.medicines = t("rx.errors.medicinesRequired");
    form.medicines.forEach((medicine, index) => {
        const at = (field) => `medicines[${index}].${field}`;
        if (medicine.name.trim().length < 2) errors[at("name")] = t("rx.errors.nameRequired");
        if (!medicine.dosage.trim()) errors[at("dosage")] = t("rx.errors.dosageRequired");
        if (!medicine.frequency.trim()) errors[at("frequency")] = t("rx.errors.frequencyRequired");
        if (!medicine.duration.trim()) errors[at("duration")] = t("rx.errors.durationRequired");
    });
    return errors;
};

const toPayload = (form, appointment) => {
    const optional = (value) => (value.trim() ? value.trim() : undefined);
    return {
        appointmentId: appointment._id,
        patientId: idOf(appointment.patientId),
        hospitalId: idOf(appointment.hospitalId),
        diagnosis: form.diagnosis.trim(),
        clinicalNotes: optional(form.clinicalNotes),
        generalInstructions: optional(form.generalInstructions),
        medicines: form.medicines.map((m) => ({
            name: m.name.trim(),
            dosage: m.dosage.trim(),
            frequency: m.frequency.trim(),
            duration: m.duration.trim(),
            route: optional(m.route),
            instructions: optional(m.instructions),
            drugList: m.drugList || "O",
        })),
    };
};

// Shown when the patient shares their profile: allergies before prescribing.
const AllergyCheck = ({ patientId }) => {
    const { t } = useTranslation("doctor");
    const patients = usePatients();
    const grant = (patients.data || []).find((g) => idOf(g.patientId) === patientId);
    const canSeeProfile = grant?.scopes?.includes("PROFILE");

    const record = useQuery({
        queryKey: keys.patient(patientId),
        queryFn: () => api(`/doctors/patients/${patientId}`),
        enabled: Boolean(canSeeProfile),
        staleTime: 300000,
        retry: false,
    });

    if (!canSeeProfile) {
        return <p className="subtle">{t("rx.allergiesNotShared")}</p>;
    }

    if (record.isPending) return <p className="subtle">{t("rx.checkingAllergies")}</p>;
    if (record.isError) return null;

    const allergies = record.data.patient?.allergies || [];

    return allergies.length > 0 ? (
        <div className="dr-allergies stack-sm" role="note" aria-label={t("rx.recordedAllergies")}>
            <strong style={{ color: "var(--danger-700)" }}>
                <ShieldAlert size={16} aria-hidden style={{ verticalAlign: "-3px" }} /> {t("record.allergies")}
            </strong>
            <div className="row" style={{ gap: "var(--space-2)" }}>
                {allergies.map((allergy) => (
                    <span key={allergy} className="badge">
                        {allergy}
                    </span>
                ))}
            </div>
        </div>
    ) : (
        <p className="subtle">{t("rx.noAllergiesRecorded")}</p>
    );
};

const MedicineEditor = ({ medicine, index, count, errors, onChange, onRemove, nameRef, teleconsult }) => {
    const { t } = useTranslation("doctor");
    const at = (field) => errors[`medicines[${index}].${field}`];
    const bind = (field) => ({
        value: medicine[field],
        onChange: (event) => onChange({ ...medicine, [field]: event.target.value }),
        error: at(field),
    });
    const drugListOptions = DRUG_LISTS.map((value) => ({ value, label: t(`rx.drugLists.${value}`) }));

    return (
        <fieldset className="dr-med stack-sm" style={{ margin: 0 }}>
            <legend className="visually-hidden">{t("rx.medicineNumber", { number: index + 1 })}</legend>
            <div className="row-between">
                <strong>{t("rx.medicineNumber", { number: index + 1 })}</strong>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={onRemove}
                    disabled={count === 1}
                    aria-label={
                        medicine.name
                            ? t("rx.removeMedicineNamed", { number: index + 1, name: medicine.name })
                            : t("rx.removeMedicine", { number: index + 1 })
                    }
                >
                    <Trash2 size={16} aria-hidden /> {t("common:actions.remove")}
                </Button>
            </div>
            <div className="dr-med-grid">
                <TextField label={t("rx.fields.name")} placeholder={t("rx.fields.namePlaceholder")} maxLength={200} ref={nameRef} {...bind("name")} />
                <TextField label={t("rx.fields.dosage")} placeholder={t("rx.fields.dosagePlaceholder")} maxLength={100} {...bind("dosage")} />
                <TextField label={t("rx.fields.frequency")} list="rx-frequencies" maxLength={100} {...bind("frequency")} />
                <TextField label={t("rx.fields.duration")} list="rx-durations" maxLength={100} {...bind("duration")} />
                <TextField label={t("rx.fields.route")} list="rx-routes" maxLength={50} {...bind("route")} />
                {teleconsult && (
                    <Select label={t("rx.fields.drugList")} options={drugListOptions} {...bind("drugList")} />
                )}
            </div>
            <TextField
                label={t("rx.fields.instructions")}
                placeholder={t("rx.fields.instructionsPlaceholder")}
                maxLength={500}
                {...bind("instructions")}
            />
        </fieldset>
    );
};

// Read-only rendering of the prescription as the patient will receive it.
export const PrescriptionView = ({ prescription, patient, doctorLine }) => {
    const { t } = useTranslation("doctor");
    const facts = patient ? patientFacts(patient, t) : [];

    return (
        <article className="dr-rx-preview stack">
            <div className="row-between" style={{ alignItems: "flex-start" }}>
                <div className="stack-sm" style={{ gap: 2 }}>
                    <strong style={{ fontSize: "1.4rem" }} aria-hidden>℞</strong>
                    {doctorLine && <span className="subtle">{doctorLine}</span>}
                </div>
                <span className="subtle">{formatDate(prescription.prescriptionDate || new Date())}</span>
            </div>
            {patient && (
                <div>
                    <span className="muted">{t("rx.view.patient")} </span>
                    <strong>{patientName(patient, t)}</strong>
                    {facts.length > 0 && <span className="subtle"> · {facts.join(" · ")}</span>}
                </div>
            )}
            <div>
                <span className="muted">{t("rx.view.diagnosis")} </span>
                <strong>{prescription.diagnosis}</strong>
            </div>
            {prescription.clinicalNotes && (
                <div className="stack-sm">
                    <span className="muted">{t("rx.view.clinicalNotes")}</span>
                    <p style={{ whiteSpace: "pre-wrap" }}>{prescription.clinicalNotes}</p>
                </div>
            )}
            <ol className="stack-sm" style={{ margin: 0, paddingLeft: 22 }} aria-label={t("rx.view.medicines")}>
                {prescription.medicines.map((m, index) => (
                    <li key={m._id || m.key || index}>
                        <strong>{m.name}</strong> {m.dosage}
                        {m.route ? <span className="subtle"> ({m.route})</span> : null}
                        {m.drugList && m.drugList !== "O" ? (
                            <span className="subtle"> · {t("rx.view.listBadge", { list: m.drugList })}</span>
                        ) : null}
                        <div>
                            {m.frequency} · {m.duration}
                            {m.instructions ? <span className="muted"> · {m.instructions}</span> : null}
                        </div>
                    </li>
                ))}
            </ol>
            {prescription.generalInstructions && (
                <div className="stack-sm">
                    <span className="muted">{t("rx.view.advice")}</span>
                    <p style={{ whiteSpace: "pre-wrap" }}>{prescription.generalInstructions}</p>
                </div>
            )}
        </article>
    );
};

const GuidelinesNote = () => {
    const { t } = useTranslation("doctor");

    return (
        <p className="disclaimer">
            <Info size={14} aria-hidden style={{ verticalAlign: "-2px" }} /> {t("rx.guidelinesNote")}
        </p>
    );
};

// What the drug lists mean, shown for video consultations.
const DrugListHelp = () => {
    const { t } = useTranslation("doctor");

    return (
        <Alert tone="info" icon={Info} title={t("rx.drugListHelpTitle")}>
            {t("rx.drugListHelpBody")}
        </Alert>
    );
};

const PrescriptionForm = ({ appointment, profile }) => {
    const { t } = useTranslation("doctor");
    const teleconsult = appointment.mode === "VIDEO";
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const [form, setForm] = useState({
        diagnosis: "",
        clinicalNotes: appointment.doctorNotes || "",
        generalInstructions: "",
        medicines: [emptyMedicine()],
    });
    const [errors, setErrors] = useState({});
    const [previewing, setPreviewing] = useState(false);
    const lastNameRef = useRef(null);
    const summaryRef = useRef(null);

    const submit = useMutation({
        mutationFn: (payload) => api("/prescriptions", { method: "POST", body: payload }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: keys.prescriptions });
            navigate("/doctor/prescriptions", {
                replace: true,
                state: { issuedFor: patientName(appointment.patientId, t) },
            });
        },
        onError: (error) => {
            if (Object.keys(error.errors || {}).length) {
                setErrors(error.errors);
                setPreviewing(false);
            }
            if (error.status === 409) {
                queryClient.invalidateQueries({ queryKey: keys.prescriptions });
            }
        },
    });

    const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

    const updateMedicine = (index, medicine) =>
        setForm((f) => ({ ...f, medicines: f.medicines.map((m, i) => (i === index ? medicine : m)) }));

    const addMedicine = () => {
        setForm((f) => ({ ...f, medicines: [...f.medicines, emptyMedicine()] }));
        // Focus the new row's name once it renders.
        setTimeout(() => lastNameRef.current?.focus(), 0);
    };

    const removeMedicine = (index) => {
        setForm((f) => ({ ...f, medicines: f.medicines.filter((_, i) => i !== index) }));
        setErrors({});
    };

    const review = (event) => {
        event.preventDefault();
        const found = validate(form, t);
        setErrors(found);
        if (Object.keys(found).length) {
            setTimeout(() => summaryRef.current?.focus(), 0);
            return;
        }
        submit.reset();
        setPreviewing(true);
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const payload = toPayload(form, appointment);
    const errorCount = Object.keys(errors).length;
    const { user } = useAuth();
    const doctorLine = prescriberLine(profile, user?.name, t);

    if (previewing) {
        return (
            <div className="stack">
                <Alert tone="info" icon={Eye} title={t("rx.previewTitle")}>
                    {t("rx.previewBody")}
                </Alert>
                <PrescriptionView prescription={payload} patient={appointment.patientId} doctorLine={doctorLine} />
                <GuidelinesNote />
                {submit.error && <Alert tone="danger">{submit.error.message}</Alert>}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button variant="secondary" onClick={() => setPreviewing(false)} disabled={submit.isPending}>
                        <ArrowLeft size={16} aria-hidden /> {t("rx.backToEdit")}
                    </Button>
                    <Button loading={submit.isPending} onClick={() => submit.mutate(payload)}>
                        <ClipboardPen size={18} aria-hidden /> {t("rx.issue")}
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <form className="stack" onSubmit={review} noValidate>
            {errorCount > 0 && (
                <div ref={summaryRef} tabIndex={-1}>
                    <Alert tone="danger" title={t("rx.fixFieldsTitle")}>
                        {errors.medicines || t("rx.fieldsNeedAttention", { count: errorCount })}
                    </Alert>
                </div>
            )}

            <Card title={t("rx.diagnosisCard")}>
                <div className="stack">
                    <TextField
                        label={t("rx.fields.diagnosis")}
                        placeholder={t("rx.fields.diagnosisPlaceholder")}
                        maxLength={1000}
                        value={form.diagnosis}
                        onChange={set("diagnosis")}
                        error={errors.diagnosis}
                        autoFocus
                    />
                    <TextArea
                        label={t("rx.fields.clinicalNotes")}
                        hint={t("rx.fields.clinicalNotesHint")}
                        maxLength={2000}
                        value={form.clinicalNotes}
                        onChange={set("clinicalNotes")}
                        error={errors.clinicalNotes}
                    />
                </div>
            </Card>

            <Card
                title={t("rx.medicinesCard", { count: form.medicines.length })}
                actions={
                    <Button variant="secondary" size="sm" onClick={addMedicine}>
                        <Plus size={16} aria-hidden /> {t("rx.addMedicine")}
                    </Button>
                }
            >
                <div className="stack">
                    {teleconsult && <DrugListHelp />}
                    {form.medicines.map((medicine, index) => (
                        <MedicineEditor
                            key={medicine.key}
                            medicine={medicine}
                            index={index}
                            count={form.medicines.length}
                            errors={errors}
                            nameRef={index === form.medicines.length - 1 ? lastNameRef : undefined}
                            teleconsult={teleconsult}
                            onChange={(value) => updateMedicine(index, value)}
                            onRemove={() => removeMedicine(index)}
                        />
                    ))}
                    <Button variant="ghost" onClick={addMedicine} style={{ alignSelf: "flex-start" }}>
                        <Plus size={16} aria-hidden /> {t("rx.addAnotherMedicine")}
                    </Button>
                </div>
                {/* Suggestions insert the English wording, so the saved
                    prescription reads the same for every pharmacist and
                    doctor; the doctor's language is shown alongside. */}
                <datalist id="rx-frequencies">
                    {FREQUENCY_KEYS.map((key) => (
                        <SuggestionOption key={key} t={t} k={`rx.suggest.frequency.${key}`} />
                    ))}
                    {FREQUENCY_PATTERNS.map((value) => <option key={value} value={value} />)}
                </datalist>
                <datalist id="rx-durations">
                    {DURATION_KEYS.map((key) => (
                        <SuggestionOption key={key} t={t} k={`rx.suggest.duration.${key}`} />
                    ))}
                </datalist>
                <datalist id="rx-routes">
                    {ROUTE_KEYS.map((key) => (
                        <SuggestionOption key={key} t={t} k={`rx.suggest.route.${key}`} />
                    ))}
                </datalist>
            </Card>

            <Card title={t("rx.adviceCard")}>
                <TextArea
                    label={t("rx.fields.generalInstructions")}
                    hint={t("rx.fields.generalInstructionsHint")}
                    maxLength={2000}
                    value={form.generalInstructions}
                    onChange={set("generalInstructions")}
                    error={errors.generalInstructions}
                />
            </Card>

            <GuidelinesNote />

            <div className="row" style={{ justifyContent: "flex-end" }}>
                <Link to="/doctor/appointments?tab=past" className="btn btn-secondary">
                    {t("common:actions.cancel")}
                </Link>
                <Button type="submit">
                    <Eye size={18} aria-hidden /> {t("rx.preview")}
                </Button>
            </div>
        </form>
    );
};

// Picker shown when no appointment is given: completed visits still
// waiting for a prescription.
const AppointmentPicker = ({ appointments, prescribedIds }) => {
    const { t } = useTranslation("doctor");
    const [, setParams] = useSearchParams();
    const waiting = appointments
        .filter((a) => a.status === "COMPLETED" && !prescribedIds.has(a._id))
        .sort(byDateDesc);

    if (waiting.length === 0) {
        return (
            <Card>
                <EmptyState
                    icon={ClipboardPen}
                    title={t("rx.picker.emptyTitle")}
                    description={t("rx.picker.emptyDescription")}
                    action={
                        <Link to="/doctor/appointments?tab=upcoming" className="btn btn-secondary">
                            {t("rx.goToAppointments")}
                        </Link>
                    }
                />
            </Card>
        );
    }

    return (
        <Card title={t("rx.picker.title")}>
            <div className="stack-sm">
                {waiting.map((a) => (
                    <button
                        key={a._id}
                        type="button"
                        className="dr-option"
                        onClick={() => setParams({ appointmentId: a._id })}
                    >
                        <PatientSummary patient={a.patientId} />
                        <span className="subtle" style={{ textAlign: "right" }}>
                            {formatDate(a.appointmentDate)}
                            <br />
                            {a.reason}
                        </span>
                    </button>
                ))}
            </div>
        </Card>
    );
};

const NewPrescriptionContent = ({ profile }) => {
    const { t } = useTranslation("doctor");
    const [params] = useSearchParams();
    const appointmentId = params.get("appointmentId");
    const appointments = useAppointments();
    const prescriptions = usePrescriptions();

    const prescribedIds = useMemo(
        () => new Set((prescriptions.data || []).map((rx) => idOf(rx.appointmentId))),
        [prescriptions.data]
    );

    if (!profile.isVerified) {
        return <VerificationBanner profile={profile} />;
    }

    return (
        <QueryState query={appointments}>
            {(items) => {
                if (!appointmentId) {
                    return prescriptions.isPending ? null : (
                        <AppointmentPicker appointments={items} prescribedIds={prescribedIds} />
                    );
                }

                const appointment = items.find((a) => a._id === appointmentId);

                if (!appointment) {
                    return (
                        <Alert tone="danger" title={t("rx.notFoundTitle")}>
                            <Trans
                                t={t}
                                i18nKey="rx.notFoundBody"
                                components={{ link: <Link to="/doctor/prescriptions/new" /> }}
                            />
                        </Alert>
                    );
                }

                if (appointment.status !== "COMPLETED") {
                    return (
                        <Alert tone="warning" title={t("rx.notCompletedTitle")}>
                            <Trans
                                t={t}
                                i18nKey="rx.notCompletedBody"
                                values={{ status: statusLabel(appointment.status) }}
                                components={{ link: <Link to="/doctor/appointments?tab=upcoming" /> }}
                            />
                        </Alert>
                    );
                }

                if (prescribedIds.has(appointment._id)) {
                    return (
                        <Alert tone="info" title={t("rx.alreadyTitle")}>
                            <Trans
                                t={t}
                                i18nKey="rx.alreadyBody"
                                components={{ link: <Link to="/doctor/prescriptions" /> }}
                            />
                        </Alert>
                    );
                }

                return (
                    <div className="stack">
                        <Card tight>
                            <div className="stack-sm">
                                <div className="row-between">
                                    <PatientSummary patient={appointment.patientId} />
                                    <Badge tone="success">
                                        {t("rx.seen", {
                                            date: formatDate(appointment.appointmentDate),
                                            time: formatTime(appointment.appointmentDate),
                                        })}
                                    </Badge>
                                </div>
                                <span>
                                    <span className="muted">{t("rx.reasonForVisit")} </span>
                                    {appointment.reason}
                                </span>
                                <AllergyCheck patientId={idOf(appointment.patientId)} />
                            </div>
                        </Card>
                        <PrescriptionForm key={appointment._id} appointment={appointment} profile={profile} />
                    </div>
                );
            }}
        </QueryState>
    );
};

export const NewPrescriptionPage = () => {
    const { t } = useTranslation("doctor");

    return (
        <>
            <PageHeader
                title={t("appointment.writePrescription")}
                actions={
                    <Link to="/doctor/prescriptions" className="btn btn-ghost">
                        <ArrowLeft size={16} aria-hidden /> {t("nav.prescriptions")}
                    </Link>
                }
            />
            <ProfileGate>{(profile) => <NewPrescriptionContent profile={profile} />}</ProfileGate>
        </>
    );
};
