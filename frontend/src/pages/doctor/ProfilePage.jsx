import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Building2, CheckCircle2, Copy, Plus, Search, Trash2 } from "lucide-react";

import { api, queryString } from "../../lib/api";
import { formatCurrency, formatDate, humanize } from "../../lib/format";
import {
    Alert,
    Button,
    Card,
    EmptyState,
    Modal,
    PageHeader,
    Select,
    Spinner,
    StatusBadge,
    TextArea,
    TextField,
    ErrorState,
} from "../../components/ui";
import { VerificationBanner } from "./shared";
import { DAYS, keys, useProfile } from "./doctorData";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const SLOT_OPTIONS = [5, 10, 15, 20, 30, 45, 60, 90, 120];
const WEEKDAYS = DAYS.slice(0, 5);

let windowKey = 0;
const newWindow = (startTime = "09:00", endTime = "13:00") => ({ key: ++windowKey, startTime, endTime });

const toForm = (profile) => {
    const timings = Object.fromEntries(DAYS.map((day) => [day, []]));
    (profile?.consultationTimings || []).forEach((t) => {
        if (timings[t.day]) timings[t.day].push(newWindow(t.startTime, t.endTime));
    });
    DAYS.forEach((day) => timings[day].sort((a, b) => a.startTime.localeCompare(b.startTime)));
    const address = profile?.clinic?.address || {};

    return {
        hospitalId: profile?.hospitalId || "",
        specialization: profile?.specialization || "",
        qualification: profile?.qualification || "",
        experience: profile?.experience ?? "",
        licenseNumber: profile?.licenseNumber || "",
        hprId: profile?.hprId || "",
        consultationFee: profile?.consultationFee ?? "",
        bio: profile?.bio || "",
        clinicName: profile?.clinic?.name || "",
        clinicStreet: address.street || "",
        clinicCity: address.city || "",
        clinicState: address.state || "",
        clinicPostalCode: address.postalCode || "",
        slotDurationMinutes: String(profile?.slotDurationMinutes || 15),
        timeZone: profile?.timeZone || "Asia/Kolkata",
        offersVideo: Boolean(profile?.offersVideo),
        timings,
    };
};

// Flattened in DAYS order; `order` maps API error indexes back to rows.
const flattenTimings = (timings) => {
    const list = [];
    const order = [];
    DAYS.forEach((day) =>
        timings[day].forEach((w) => {
            list.push({ day, startTime: w.startTime, endTime: w.endTime });
            order.push(w.key);
        })
    );
    return { list, order };
};

const toPayload = (form) => {
    const number = (value) => (value === "" || value === null ? undefined : Number(value));
    return {
        hospitalId: form.hospitalId,
        specialization: form.specialization.trim(),
        qualification: form.qualification.trim(),
        experience: number(form.experience),
        licenseNumber: form.licenseNumber.trim(),
        hprId: form.hprId.trim(),
        consultationFee: number(form.consultationFee),
        bio: form.bio.trim(),
        clinic: {
            name: form.clinicName.trim() || undefined,
            address: {
                street: form.clinicStreet.trim() || undefined,
                city: form.clinicCity.trim() || undefined,
                state: form.clinicState.trim() || undefined,
                postalCode: form.clinicPostalCode.trim() || undefined,
                country: "India",
            },
        },
        consultationTimings: flattenTimings(form.timings).list,
        slotDurationMinutes: Number(form.slotDurationMinutes),
        timeZone: form.timeZone,
        offersVideo: form.offersVideo,
    };
};

const validate = (form) => {
    const errors = {};
    if (!form.hospitalId) errors.hospitalId = "Choose the hospital you practise at";
    if (form.specialization.trim().length < 2) errors.specialization = "Specialization is required";
    if (form.qualification.trim().length < 2) errors.qualification = "Qualification is required";
    if (form.licenseNumber.trim().length < 2) errors.licenseNumber = "Registration number is required";
    if (form.hprId.trim() && !/^\d{14}$/.test(form.hprId.replace(/[\s-]/g, ""))) errors.hprId = "HPR ID is 14 digits, e.g. 71-1234-5678-9012";
    if (form.experience !== "" && !(Number(form.experience) >= 0)) errors.experience = "Enter years as a positive number";
    if (form.consultationFee !== "" && !(Number(form.consultationFee) >= 0)) errors.consultationFee = "Enter a fee of 0 or more";
    if (form.bio.length > 1000) errors.bio = "Keep the bio under 1000 characters";

    DAYS.forEach((day) => {
        const windows = [...form.timings[day]].sort((a, b) => a.startTime.localeCompare(b.startTime));
        windows.forEach((w, index) => {
            if (!TIME.test(w.startTime) || !TIME.test(w.endTime)) {
                errors[`window.${w.key}`] = "Enter both times as HH:MM";
            } else if (w.startTime >= w.endTime) {
                errors[`window.${w.key}`] = "Start must be before end";
            } else if (index > 0 && windows[index - 1].endTime > w.startTime) {
                errors[`window.${w.key}`] = "Overlaps the previous window";
            }
        });
    });
    return errors;
};

// Maps API field errors (e.g. consultationTimings.3.time) onto the form.
const fromApiErrors = (apiErrors = {}, order) => {
    const errors = {};
    Object.entries(apiErrors).forEach(([field, message]) => {
        const match = field.match(/^consultationTimings\.(\d+)\./);
        if (match && order[Number(match[1])]) errors[`window.${order[Number(match[1])]}`] = message;
        else errors[field] = message;
    });
    return errors;
};

const useDebounced = (value, delay = 300) => {
    const [debounced, setDebounced] = useState(value);
    useEffect(() => {
        const timer = setTimeout(() => setDebounced(value), delay);
        return () => clearTimeout(timer);
    }, [value, delay]);
    return debounced;
};

const HospitalPicker = ({ value, onChange, error }) => {
    const [search, setSearch] = useState("");
    const [open, setOpen] = useState(!value);
    const term = useDebounced(search.trim());

    const current = useQuery({
        queryKey: ["hospital", value],
        queryFn: () => api(`/hospitals/${value}`),
        enabled: Boolean(value),
        staleTime: 300000,
        retry: false,
    });

    const results = useQuery({
        queryKey: ["hospitals", "search", term],
        queryFn: () => api(`/hospitals${queryString({ q: term, limit: 8 })}`),
        enabled: open,
        staleTime: 60000,
    });

    const currentLabel = current.data
        ? [current.data.hospitalName, current.data.address?.city].filter(Boolean).join(", ")
        : current.isPending && value
            ? "Loading…"
            : value
                ? "Your current hospital (not listed publicly yet)"
                : null;

    return (
        <fieldset className="stack-sm" style={{ border: 0, margin: 0, padding: 0 }}>
            <legend style={{ fontWeight: 600, fontSize: "0.9rem", marginBottom: 6 }}>Hospital *</legend>
            {value && (
                <div className="row-between dr-option" aria-pressed="true" style={{ cursor: "default" }}>
                    <span className="row" style={{ gap: "var(--space-2)" }}>
                        <Building2 size={18} aria-hidden /> <strong>{currentLabel}</strong>
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                        {open ? "Close search" : "Change"}
                    </Button>
                </div>
            )}
            {open && (
                <div className="stack-sm">
                    <label htmlFor="hospital-search" className="visually-hidden">
                        Search hospitals by name
                    </label>
                    <div className="row" style={{ gap: "var(--space-2)", flexWrap: "nowrap" }}>
                        <Search size={18} aria-hidden className="muted" />
                        <input
                            id="hospital-search"
                            className="input"
                            type="search"
                            placeholder="Search verified hospitals by name"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            aria-invalid={error ? true : undefined}
                        />
                    </div>
                    {results.isPending ? (
                        <Spinner label="Searching…" />
                    ) : results.isError ? (
                        <ErrorState error={results.error} onRetry={() => results.refetch()} />
                    ) : results.data.items.length === 0 ? (
                        <EmptyState
                            icon={Building2}
                            title="No verified hospitals found"
                            description="Only hospitals verified on Arogya Mitra are listed. Check the spelling or ask your hospital to register."
                        />
                    ) : (
                        <div className="stack-sm" role="group" aria-label="Hospitals">
                            {results.data.items.map((hospital) => (
                                <button
                                    key={hospital._id}
                                    type="button"
                                    className="dr-option"
                                    aria-pressed={hospital._id === value}
                                    onClick={() => {
                                        onChange(hospital._id);
                                        setOpen(false);
                                        setSearch("");
                                    }}
                                >
                                    <strong>{hospital.hospitalName}</strong>
                                    <span className="subtle">
                                        {[hospital.address?.city, hospital.address?.state].filter(Boolean).join(", ")}
                                    </span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}
            {error && <span className="error" role="alert" style={{ color: "var(--danger-600)", fontSize: "0.82rem" }}>{error}</span>}
        </fieldset>
    );
};

const TimingsEditor = ({ timings, errors, onChange }) => {
    const setDay = (day, windows) => onChange({ ...timings, [day]: windows });

    const updateWindow = (day, key, field, value) =>
        setDay(day, timings[day].map((w) => (w.key === key ? { ...w, [field]: value } : w)));

    const addWindow = (day) => {
        const last = timings[day][timings[day].length - 1];
        // A sensible next window: afternoon after a morning session.
        const next = last ? newWindow(last.endTime < "17:00" ? "17:00" : last.endTime, last.endTime < "17:00" ? "20:00" : "23:59") : newWindow();
        setDay(day, [...timings[day], next]);
    };

    const copyMonday = () => {
        const copy = Object.fromEntries(
            DAYS.map((day) => [
                day,
                WEEKDAYS.includes(day) && day !== "MONDAY"
                    ? timings.MONDAY.map((w) => newWindow(w.startTime, w.endTime))
                    : timings[day],
            ])
        );
        onChange(copy);
    };

    return (
        <div className="stack-sm">
            <div className="row-between">
                <p className="subtle">Patients can book slots only inside these hours. Add more than one window for split sessions.</p>
                <Button size="sm" variant="secondary" onClick={copyMonday} disabled={timings.MONDAY.length === 0}>
                    <Copy size={16} aria-hidden /> Copy Monday to weekdays
                </Button>
            </div>
            <div>
                {DAYS.map((day) => (
                    <div key={day} className="dr-day" role="group" aria-labelledby={`day-${day}`}>
                        <strong id={`day-${day}`} style={{ paddingTop: 8 }}>{humanize(day)}</strong>
                        <div className="stack-sm">
                            {timings[day].length === 0 && <span className="subtle" style={{ paddingTop: 8 }}>Not available</span>}
                            {timings[day].map((w, index) => {
                                const error = errors[`window.${w.key}`];
                                const label = `${humanize(day)} window ${index + 1}`;
                                return (
                                    <div key={w.key} className="stack-sm" style={{ gap: 2 }}>
                                        <div className="dr-window">
                                            <input
                                                type="time"
                                                className="input"
                                                aria-label={`${label} start`}
                                                value={w.startTime}
                                                onChange={(e) => updateWindow(day, w.key, "startTime", e.target.value)}
                                                aria-invalid={error ? true : undefined}
                                                required
                                            />
                                            <span className="muted" aria-hidden>to</span>
                                            <input
                                                type="time"
                                                className="input"
                                                aria-label={`${label} end`}
                                                value={w.endTime}
                                                onChange={(e) => updateWindow(day, w.key, "endTime", e.target.value)}
                                                aria-invalid={error ? true : undefined}
                                                required
                                            />
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                aria-label={`Remove ${label}`}
                                                onClick={() => setDay(day, timings[day].filter((x) => x.key !== w.key))}
                                            >
                                                <Trash2 size={16} aria-hidden />
                                            </Button>
                                        </div>
                                        {error && <span role="alert" style={{ color: "var(--danger-600)", fontSize: "0.82rem" }}>{error}</span>}
                                    </div>
                                );
                            })}
                            <Button
                                size="sm"
                                variant="ghost"
                                style={{ alignSelf: "flex-start" }}
                                onClick={() => addWindow(day)}
                                aria-label={`Add hours on ${humanize(day)}`}
                            >
                                <Plus size={16} aria-hidden /> Add hours
                            </Button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

const VerificationCard = ({ profile }) => (
    <Card tight>
        <div className="row-between">
            <div className="stack-sm" style={{ gap: 2 }}>
                <strong>Verification</strong>
                <span className="subtle">
                    {profile.isVerified
                        ? `Verified${profile.verifiedAt ? ` on ${formatDate(profile.verifiedAt)}` : ""}. Patients can book you${profile.consultationFee ? ` at ${formatCurrency(profile.consultationFee)}` : ""}.`
                        : "Your hospital or an Arogya Mitra admin verifies your registration."}
                </span>
                {profile.verificationNote && !profile.isVerified && (
                    <span className="subtle">Note: {profile.verificationNote}</span>
                )}
            </div>
            <StatusBadge status={profile.verificationStatus} />
        </div>
    </Card>
);

const ProfileForm = ({ profile, onSaved, justSaved }) => {
    const queryClient = useQueryClient();
    const initial = useMemo(() => toForm(profile), [profile]);
    const [form, setForm] = useState(initial);
    const [errors, setErrors] = useState({});
    const [confirming, setConfirming] = useState(false);
    const [saved, setSaved] = useState(justSaved);
    const orderRef = useRef([]);
    const summaryRef = useRef(null);
    const isNew = !profile;

    const save = useMutation({
        mutationFn: (payload) =>
            api("/doctors/profile", { method: isNew ? "POST" : "PUT", body: payload }),
        onSuccess: (data) => {
            setConfirming(false);
            onSaved();
            // The page remounts this form with the saved profile as baseline.
            queryClient.setQueryData(keys.profile, data);
            queryClient.invalidateQueries({ queryKey: keys.all });
        },
        onError: (error) => {
            setConfirming(false);
            setErrors(fromApiErrors(error.errors, orderRef.current));
            setTimeout(() => summaryRef.current?.focus(), 0);
        },
    });

    const set = (field) => (event) => {
        setSaved(false);
        setForm((f) => ({ ...f, [field]: event.target.value }));
    };
    const update = (patch) => {
        setSaved(false);
        setForm((f) => ({ ...f, ...patch }));
    };

    const payload = toPayload(form);
    const dirty = JSON.stringify(payload) !== JSON.stringify(toPayload(initial));
    const resetsVerification =
        !isNew &&
        profile.verificationStatus !== "PENDING" &&
        (payload.licenseNumber !== profile.licenseNumber || String(payload.hospitalId) !== String(profile.hospitalId));

    const doSave = () => {
        orderRef.current = flattenTimings(form.timings).order;
        save.mutate(payload);
    };

    const submit = (event) => {
        event.preventDefault();
        const found = validate(form);
        setErrors(found);
        save.reset();
        if (Object.keys(found).length) {
            setTimeout(() => summaryRef.current?.focus(), 0);
            return;
        }
        if (resetsVerification) setConfirming(true);
        else doSave();
    };

    const errorCount = Object.keys(errors).length;
    const timezoneOptions = [...new Set(["Asia/Kolkata", form.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone])]
        .filter(Boolean)
        .map((zone) => ({ value: zone, label: zone.replace("_", " ") }));

    return (
        <form className="stack" onSubmit={submit} noValidate>
            {(errorCount > 0 || save.error) && (
                <div ref={summaryRef} tabIndex={-1}>
                    <Alert tone="danger" title={errorCount ? "Please fix the highlighted fields" : "Could not save"}>
                        {save.error && !Object.keys(save.error.errors || {}).length
                            ? save.error.message
                            : errors.hospitalId || null}
                    </Alert>
                </div>
            )}

            <Card title="Practice">
                <div className="stack">
                    <HospitalPicker
                        value={form.hospitalId}
                        onChange={(hospitalId) => update({ hospitalId })}
                        error={errors.hospitalId}
                    />
                    <div className="grid-2">
                        <TextField
                            label="Specialization *"
                            placeholder="e.g. Cardiology"
                            maxLength={100}
                            value={form.specialization}
                            onChange={set("specialization")}
                            error={errors.specialization}
                        />
                        <TextField
                            label="Qualification *"
                            placeholder="e.g. MBBS, MD (Medicine)"
                            maxLength={200}
                            value={form.qualification}
                            onChange={set("qualification")}
                            error={errors.qualification}
                        />
                        <TextField
                            label="Medical registration number *"
                            hint="As issued by the NMC or your State Medical Council."
                            maxLength={100}
                            value={form.licenseNumber}
                            onChange={set("licenseNumber")}
                            error={errors.licenseNumber}
                            autoComplete="off"
                        />
                        <TextField
                            label="HPR ID (optional)"
                            hint="Your ABDM Healthcare Professionals Registry ID."
                            placeholder="71-1234-5678-9012"
                            inputMode="numeric"
                            maxLength={20}
                            value={form.hprId}
                            onChange={set("hprId")}
                            error={errors.hprId}
                            autoComplete="off"
                        />
                        <TextField
                            label="Experience (years)"
                            type="number"
                            min={0}
                            inputMode="numeric"
                            value={form.experience}
                            onChange={set("experience")}
                            error={errors.experience}
                        />
                    </div>
                    {!isNew && (payload.licenseNumber !== profile.licenseNumber || String(payload.hospitalId) !== String(profile.hospitalId)) && (
                        <Alert tone="warning" icon={AlertTriangle}>
                            Changing your registration number or hospital sends your profile back for
                            verification. You won't receive bookings or be able to prescribe until it's approved.
                        </Alert>
                    )}
                    <TextArea
                        label="About you"
                        hint={`Shown to patients. ${1000 - form.bio.length} characters left.`}
                        maxLength={1000}
                        value={form.bio}
                        onChange={set("bio")}
                        error={errors.bio}
                    />
                </div>
            </Card>

            <Card title="Consultation">
                <div className="stack">
                    <div className="grid-2">
                        <TextField
                            label="Consultation fee (₹)"
                            type="number"
                            min={0}
                            inputMode="numeric"
                            value={form.consultationFee}
                            onChange={set("consultationFee")}
                            error={errors.consultationFee}
                        />
                        <Select
                            label="Slot length"
                            hint="How long each bookable appointment is."
                            value={form.slotDurationMinutes}
                            onChange={set("slotDurationMinutes")}
                            error={errors.slotDurationMinutes}
                            options={[...new Set([...SLOT_OPTIONS, Number(form.slotDurationMinutes)])]
                                .sort((a, b) => a - b)
                                .map((m) => ({ value: String(m), label: `${m} minutes` }))}
                        />
                        <Select
                            label="Time zone of your hours"
                            value={form.timeZone}
                            onChange={set("timeZone")}
                            error={errors.timeZone}
                            options={timezoneOptions}
                        />
                    </div>
                    <label className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap", cursor: "pointer" }}>
                        <input
                            type="checkbox"
                            checked={form.offersVideo}
                            onChange={(event) => update({ offersVideo: event.target.checked })}
                            style={{ marginTop: 4, width: 18, height: 18, flexShrink: 0 }}
                        />
                        <span>
                            Offer video consultations
                            <span className="subtle" style={{ display: "block" }}>
                                Patients can choose video when booking your slots. Teleconsultations follow the
                                Telemedicine Practice Guidelines 2020 (consent, identity check, drug lists).
                            </span>
                        </span>
                    </label>
                    <h3>Weekly hours</h3>
                    <TimingsEditor
                        timings={form.timings}
                        errors={errors}
                        onChange={(timings) => update({ timings })}
                    />
                    {errors.consultationTimings && <Alert tone="danger">{errors.consultationTimings}</Alert>}
                </div>
            </Card>

            <Card title="Clinic (optional)">
                <div className="grid-2">
                    <TextField label="Clinic name" value={form.clinicName} onChange={set("clinicName")} />
                    <TextField label="Street" value={form.clinicStreet} onChange={set("clinicStreet")} />
                    <TextField label="City" value={form.clinicCity} onChange={set("clinicCity")} />
                    <TextField label="State" value={form.clinicState} onChange={set("clinicState")} />
                    <TextField
                        label="PIN code"
                        inputMode="numeric"
                        maxLength={6}
                        value={form.clinicPostalCode}
                        onChange={set("clinicPostalCode")}
                    />
                </div>
            </Card>

            <div className="row" style={{ justifyContent: "flex-end" }}>
                <span role="status" className="row" style={{ gap: 6, color: "var(--success-600)" }}>
                    {saved && !dirty && (
                        <>
                            <CheckCircle2 size={18} aria-hidden /> {isNew ? "Profile created" : "All changes saved"}
                        </>
                    )}
                </span>
                {dirty && !isNew && (
                    <Button
                        variant="secondary"
                        onClick={() => {
                            setForm(initial);
                            setErrors({});
                            save.reset();
                        }}
                        disabled={save.isPending}
                    >
                        Discard changes
                    </Button>
                )}
                <Button type="submit" loading={save.isPending && !confirming} disabled={!isNew && !dirty}>
                    {isNew ? "Create profile" : "Save changes"}
                </Button>
            </div>

            {confirming && (
                <Modal
                    title="Send profile for re-verification?"
                    onClose={() => setConfirming(false)}
                    footer={
                        <>
                            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={save.isPending}>
                                Go back
                            </Button>
                            <Button variant="danger" loading={save.isPending} onClick={doSave}>
                                Save and re-verify
                            </Button>
                        </>
                    }
                >
                    <p>
                        You changed your {payload.licenseNumber !== profile.licenseNumber ? "registration number" : "hospital"}
                        {payload.licenseNumber !== profile.licenseNumber && String(payload.hospitalId) !== String(profile.hospitalId)
                            ? " and hospital"
                            : ""}
                        . Your verification will be reset to pending.
                    </p>
                    <p className="muted">
                        Until it's approved again, patients can't book you and you can't write prescriptions.
                        Existing appointments are not affected.
                    </p>
                </Modal>
            )}
        </form>
    );
};

export const ProfilePage = () => {
    const profile = useProfile();
    const [justSaved, setJustSaved] = useState(false);

    return (
        <>
            <PageHeader
                title={profile.data === null ? "Set up your profile" : "Profile & schedule"}
                description="Your practice details, fee and weekly consultation hours."
            />
            {profile.isPending ? (
                <Spinner />
            ) : profile.isError ? (
                <ErrorState error={profile.error} onRetry={() => profile.refetch()} />
            ) : (
                <div className="stack dr-shrink">
                    {profile.data ? <VerificationCard profile={profile.data} /> : <VerificationBanner profile={null} compact />}
                    <ProfileForm
                        key={profile.data?.updatedAt || "new"}
                        profile={profile.data}
                        justSaved={justSaved}
                        onSaved={() => setJustSaved(true)}
                    />
                </div>
            )}
        </>
    );
};
