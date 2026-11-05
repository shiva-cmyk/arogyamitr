import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ClipboardPen, Eye, Info, Plus, ShieldAlert, Trash2 } from "lucide-react";

import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate, formatTime } from "../../lib/format";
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

const FREQUENCIES = [
    "Once daily (OD)",
    "Twice daily (BD)",
    "Three times daily (TDS)",
    "Four times daily (QID)",
    "At bedtime (HS)",
    "As needed (SOS)",
    "1-0-1",
    "1-1-1",
    "1-0-0",
    "0-0-1",
];
const DURATIONS = ["3 days", "5 days", "7 days", "10 days", "14 days", "1 month", "3 months", "Until next review"];
const ROUTES = ["Oral", "Topical", "Inhalation", "Sublingual", "Eye drops", "Ear drops", "Nasal", "Intramuscular", "Intravenous", "Subcutaneous"];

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
// for video consultations.
const DRUG_LISTS = [
    { value: "O", label: "List O: safe, common (any teleconsult)" },
    { value: "A", label: "List A: after a video consult" },
    { value: "B", label: "List B: follow-up add-on only" },
    { value: "PROHIBITED", label: "Prohibited: in person only" },
];

// Mirrors prescription.validation.js so most mistakes never reach the API.
const validate = (form) => {
    const errors = {};
    if (form.diagnosis.trim().length < 2) errors.diagnosis = "Diagnosis is required";
    if (form.medicines.length === 0) errors.medicines = "Add at least one medicine";
    form.medicines.forEach((medicine, index) => {
        const at = (field) => `medicines[${index}].${field}`;
        if (medicine.name.trim().length < 2) errors[at("name")] = "Medicine name is required";
        if (!medicine.dosage.trim()) errors[at("dosage")] = "Dosage is required";
        if (!medicine.frequency.trim()) errors[at("frequency")] = "Frequency is required";
        if (!medicine.duration.trim()) errors[at("duration")] = "Duration is required";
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
        return (
            <p className="subtle">
                This patient hasn't shared their profile with you, so allergies aren't available here.
                Confirm allergies with the patient before prescribing.
            </p>
        );
    }

    if (record.isPending) return <p className="subtle">Checking recorded allergies…</p>;
    if (record.isError) return null;

    const allergies = record.data.patient?.allergies || [];

    return allergies.length > 0 ? (
        <div className="dr-allergies stack-sm" role="note" aria-label="Recorded allergies">
            <strong style={{ color: "var(--danger-700)" }}>
                <ShieldAlert size={16} aria-hidden style={{ verticalAlign: "-3px" }} /> Allergies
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
        <p className="subtle">No allergies recorded by the patient.</p>
    );
};

const MedicineEditor = ({ medicine, index, count, errors, onChange, onRemove, nameRef, teleconsult }) => {
    const at = (field) => errors[`medicines[${index}].${field}`];
    const bind = (field) => ({
        value: medicine[field],
        onChange: (event) => onChange({ ...medicine, [field]: event.target.value }),
        error: at(field),
    });

    return (
        <fieldset className="dr-med stack-sm" style={{ margin: 0 }}>
            <legend className="visually-hidden">Medicine {index + 1}</legend>
            <div className="row-between">
                <strong>Medicine {index + 1}</strong>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={onRemove}
                    disabled={count === 1}
                    aria-label={`Remove medicine ${index + 1}${medicine.name ? ` (${medicine.name})` : ""}`}
                >
                    <Trash2 size={16} aria-hidden /> Remove
                </Button>
            </div>
            <div className="dr-med-grid">
                <TextField label="Name *" placeholder="e.g. Paracetamol" maxLength={200} ref={nameRef} {...bind("name")} />
                <TextField label="Dosage *" placeholder="e.g. 500 mg" maxLength={100} {...bind("dosage")} />
                <TextField label="Frequency *" list="rx-frequencies" maxLength={100} {...bind("frequency")} />
                <TextField label="Duration *" list="rx-durations" maxLength={100} {...bind("duration")} />
                <TextField label="Route" list="rx-routes" maxLength={50} {...bind("route")} />
                {teleconsult && (
                    <Select label="Telemedicine drug list" options={DRUG_LISTS} {...bind("drugList")} />
                )}
            </div>
            <TextField
                label="Instructions"
                placeholder="e.g. After food"
                maxLength={500}
                {...bind("instructions")}
            />
        </fieldset>
    );
};

// Read-only rendering of the prescription as the patient will receive it.
export const PrescriptionView = ({ prescription, patient, doctorLine }) => (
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
                <span className="muted">Patient: </span>
                <strong>{patientName(patient)}</strong>
                {patientFacts(patient).length > 0 && <span className="subtle"> · {patientFacts(patient).join(" · ")}</span>}
            </div>
        )}
        <div>
            <span className="muted">Diagnosis: </span>
            <strong>{prescription.diagnosis}</strong>
        </div>
        {prescription.clinicalNotes && (
            <div className="stack-sm">
                <span className="muted">Clinical notes</span>
                <p style={{ whiteSpace: "pre-wrap" }}>{prescription.clinicalNotes}</p>
            </div>
        )}
        <ol className="stack-sm" style={{ margin: 0, paddingLeft: 22 }} aria-label="Medicines">
            {prescription.medicines.map((m, index) => (
                <li key={m._id || m.key || index}>
                    <strong>{m.name}</strong> {m.dosage}
                    {m.route ? <span className="subtle"> ({m.route})</span> : null}
                    {m.drugList && m.drugList !== "O" ? <span className="subtle"> · List {m.drugList}</span> : null}
                    <div>
                        {m.frequency} · {m.duration}
                        {m.instructions ? <span className="muted"> · {m.instructions}</span> : null}
                    </div>
                </li>
            ))}
        </ol>
        {prescription.generalInstructions && (
            <div className="stack-sm">
                <span className="muted">Advice</span>
                <p style={{ whiteSpace: "pre-wrap" }}>{prescription.generalInstructions}</p>
            </div>
        )}
    </article>
);

const GuidelinesNote = () => (
    <p className="disclaimer">
        <Info size={14} aria-hidden style={{ verticalAlign: "-2px" }} /> You are responsible for this
        prescription as the registered medical practitioner. Under the Telemedicine Practice
        Guidelines (2020), prescribe only after an adequate consultation, and do not prescribe
        Schedule X or other restricted drugs through teleconsultation. The prescription is issued
        under your name and registration number.
    </p>
);

// What the drug lists mean, shown for video consultations.
const DrugListHelp = () => (
    <Alert tone="info" icon={Info} title="This was a video consultation">
        Choose each medicine's list under the Telemedicine Practice Guidelines 2020. List O (e.g.
        paracetamol, ORS) can be prescribed in any teleconsultation. List A needs a video
        consultation that actually took place. List B is only for a follow-up of a patient you have
        seen before, as an add-on. Prohibited drugs (e.g. Schedule X, NDPS) can't be prescribed by
        teleconsultation; ask the patient to visit in person.
    </Alert>
);

const PrescriptionForm = ({ appointment, profile }) => {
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
                state: { issuedFor: patientName(appointment.patientId) },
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
        const found = validate(form);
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
    const doctorLine = prescriberLine(profile, user?.name);

    if (previewing) {
        return (
            <div className="stack">
                <Alert tone="info" icon={Eye} title="Review before issuing">
                    The patient is notified as soon as you issue it. Prescriptions can't be edited later,
                    only marked completed or cancelled.
                </Alert>
                <PrescriptionView prescription={payload} patient={appointment.patientId} doctorLine={doctorLine} />
                <GuidelinesNote />
                {submit.error && <Alert tone="danger">{submit.error.message}</Alert>}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button variant="secondary" onClick={() => setPreviewing(false)} disabled={submit.isPending}>
                        <ArrowLeft size={16} aria-hidden /> Back to edit
                    </Button>
                    <Button loading={submit.isPending} onClick={() => submit.mutate(payload)}>
                        <ClipboardPen size={18} aria-hidden /> Issue prescription
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <form className="stack" onSubmit={review} noValidate>
            {errorCount > 0 && (
                <div ref={summaryRef} tabIndex={-1}>
                    <Alert tone="danger" title="Please fix the highlighted fields">
                        {errors.medicines || `${errorCount} field${errorCount === 1 ? "" : "s"} need attention.`}
                    </Alert>
                </div>
            )}

            <Card title="Diagnosis">
                <div className="stack">
                    <TextField
                        label="Diagnosis *"
                        placeholder="e.g. Acute viral pharyngitis"
                        maxLength={1000}
                        value={form.diagnosis}
                        onChange={set("diagnosis")}
                        error={errors.diagnosis}
                        autoFocus
                    />
                    <TextArea
                        label="Clinical notes"
                        hint="Findings, vitals and history relevant to this prescription. Pre-filled from your consultation notes."
                        maxLength={2000}
                        value={form.clinicalNotes}
                        onChange={set("clinicalNotes")}
                        error={errors.clinicalNotes}
                    />
                </div>
            </Card>

            <Card
                title={`Medicines (${form.medicines.length})`}
                actions={
                    <Button variant="secondary" size="sm" onClick={addMedicine}>
                        <Plus size={16} aria-hidden /> Add medicine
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
                        <Plus size={16} aria-hidden /> Add another medicine
                    </Button>
                </div>
                <datalist id="rx-frequencies">
                    {FREQUENCIES.map((value) => <option key={value} value={value} />)}
                </datalist>
                <datalist id="rx-durations">
                    {DURATIONS.map((value) => <option key={value} value={value} />)}
                </datalist>
                <datalist id="rx-routes">
                    {ROUTES.map((value) => <option key={value} value={value} />)}
                </datalist>
            </Card>

            <Card title="Advice for the patient">
                <TextArea
                    label="General instructions"
                    hint="Diet, activity, warning signs and when to follow up."
                    maxLength={2000}
                    value={form.generalInstructions}
                    onChange={set("generalInstructions")}
                    error={errors.generalInstructions}
                />
            </Card>

            <GuidelinesNote />

            <div className="row" style={{ justifyContent: "flex-end" }}>
                <Link to="/doctor/appointments?tab=past" className="btn btn-secondary">
                    Cancel
                </Link>
                <Button type="submit">
                    <Eye size={18} aria-hidden /> Preview
                </Button>
            </div>
        </form>
    );
};

// Picker shown when no appointment is given: completed visits still
// waiting for a prescription.
const AppointmentPicker = ({ appointments, prescribedIds }) => {
    const [, setParams] = useSearchParams();
    const waiting = appointments
        .filter((a) => a.status === "COMPLETED" && !prescribedIds.has(a._id))
        .sort(byDateDesc);

    if (waiting.length === 0) {
        return (
            <Card>
                <EmptyState
                    icon={ClipboardPen}
                    title="No consultations waiting for a prescription"
                    description="Complete an appointment first; you can then write its prescription."
                    action={
                        <Link to="/doctor/appointments?tab=upcoming" className="btn btn-secondary">
                            Go to appointments
                        </Link>
                    }
                />
            </Card>
        );
    }

    return (
        <Card title="Choose a completed consultation">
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
                        <Alert tone="danger" title="Appointment not found">
                            It may have been removed, or it isn't assigned to you.{" "}
                            <Link to="/doctor/prescriptions/new">Choose another consultation</Link>
                        </Alert>
                    );
                }

                if (appointment.status !== "COMPLETED") {
                    return (
                        <Alert tone="warning" title="Complete the consultation first">
                            This appointment is {appointment.status.toLowerCase()}. Prescriptions can only be
                            written for completed consultations.{" "}
                            <Link to="/doctor/appointments?tab=upcoming">Go to appointments</Link>
                        </Alert>
                    );
                }

                if (prescribedIds.has(appointment._id)) {
                    return (
                        <Alert tone="info" title="Already prescribed">
                            A prescription already exists for this consultation.{" "}
                            <Link to="/doctor/prescriptions">View prescriptions</Link>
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
                                        Seen {formatDate(appointment.appointmentDate)}, {formatTime(appointment.appointmentDate)}
                                    </Badge>
                                </div>
                                <span>
                                    <span className="muted">Reason for visit: </span>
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

export const NewPrescriptionPage = () => (
    <>
        <PageHeader
            title="Write prescription"
            actions={
                <Link to="/doctor/prescriptions" className="btn btn-ghost">
                    <ArrowLeft size={16} aria-hidden /> Prescriptions
                </Link>
            }
        />
        <ProfileGate>{(profile) => <NewPrescriptionContent profile={profile} />}</ProfileGate>
    </>
);
