import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Building2, CheckCircle2, Copy, Plus, Search, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { api, queryString } from "../../lib/api";
import { formatCurrency, formatDate } from "../../lib/format";
import { dayLabel } from "../../lib/labels";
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

const validate = (form, t) => {
    const errors = {};
    if (!form.hospitalId) errors.hospitalId = t("profile.errors.hospital");
    if (form.specialization.trim().length < 2) errors.specialization = t("profile.errors.specialization");
    if (form.qualification.trim().length < 2) errors.qualification = t("profile.errors.qualification");
    if (form.licenseNumber.trim().length < 2) errors.licenseNumber = t("profile.errors.licenseNumber");
    if (form.hprId.trim() && !/^\d{14}$/.test(form.hprId.replace(/[\s-]/g, ""))) errors.hprId = t("profile.errors.hprId");
    if (form.experience !== "" && !(Number(form.experience) >= 0)) errors.experience = t("profile.errors.experience");
    if (form.consultationFee !== "" && !(Number(form.consultationFee) >= 0)) errors.consultationFee = t("profile.errors.fee");
    if (form.bio.length > 1000) errors.bio = t("profile.errors.bio");

    DAYS.forEach((day) => {
        const windows = [...form.timings[day]].sort((a, b) => a.startTime.localeCompare(b.startTime));
        windows.forEach((w, index) => {
            if (!TIME.test(w.startTime) || !TIME.test(w.endTime)) {
                errors[`window.${w.key}`] = t("profile.errors.timeFormat");
            } else if (w.startTime >= w.endTime) {
                errors[`window.${w.key}`] = t("profile.errors.startBeforeEnd");
            } else if (index > 0 && windows[index - 1].endTime > w.startTime) {
                errors[`window.${w.key}`] = t("profile.errors.overlap");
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
    const { t } = useTranslation("doctor");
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
            ? t("common:state.loading")
            : value
                ? t("profile.hospital.currentUnlisted")
                : null;

    return (
        <fieldset className="stack-sm" style={{ border: 0, margin: 0, padding: 0 }}>
            <legend style={{ fontWeight: 600, fontSize: "0.9rem", marginBottom: 6 }}>{t("profile.hospital.label")}</legend>
            {value && (
                <div className="row-between dr-option" aria-pressed="true" style={{ cursor: "default" }}>
                    <span className="row" style={{ gap: "var(--space-2)" }}>
                        <Building2 size={18} aria-hidden /> <strong>{currentLabel}</strong>
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                        {open ? t("profile.hospital.closeSearch") : t("profile.hospital.change")}
                    </Button>
                </div>
            )}
            {open && (
                <div className="stack-sm">
                    <label htmlFor="hospital-search" className="visually-hidden">
                        {t("profile.hospital.searchLabel")}
                    </label>
                    <div className="row" style={{ gap: "var(--space-2)", flexWrap: "nowrap" }}>
                        <Search size={18} aria-hidden className="muted" />
                        <input
                            id="hospital-search"
                            className="input"
                            type="search"
                            placeholder={t("profile.hospital.searchPlaceholder")}
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            aria-invalid={error ? true : undefined}
                        />
                    </div>
                    {results.isPending ? (
                        <Spinner label={t("profile.hospital.searching")} />
                    ) : results.isError ? (
                        <ErrorState error={results.error} onRetry={() => results.refetch()} />
                    ) : results.data.items.length === 0 ? (
                        <EmptyState
                            icon={Building2}
                            title={t("profile.hospital.noneTitle")}
                            description={t("profile.hospital.noneDescription")}
                        />
                    ) : (
                        <div className="stack-sm" role="group" aria-label={t("profile.hospital.listLabel")}>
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
    const { t } = useTranslation("doctor");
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
                <p className="subtle">{t("profile.hours.description")}</p>
                <Button size="sm" variant="secondary" onClick={copyMonday} disabled={timings.MONDAY.length === 0}>
                    <Copy size={16} aria-hidden /> {t("profile.hours.copyMonday")}
                </Button>
            </div>
            <div>
                {DAYS.map((day) => (
                    <div key={day} className="dr-day" role="group" aria-labelledby={`day-${day}`}>
                        <strong id={`day-${day}`} style={{ paddingTop: 8 }}>{dayLabel(day)}</strong>
                        <div className="stack-sm">
                            {timings[day].length === 0 && <span className="subtle" style={{ paddingTop: 8 }}>{t("profile.hours.notAvailable")}</span>}
                            {timings[day].map((w, index) => {
                                const error = errors[`window.${w.key}`];
                                const labelParams = { day: dayLabel(day), number: index + 1 };
                                return (
                                    <div key={w.key} className="stack-sm" style={{ gap: 2 }}>
                                        <div className="dr-window">
                                            <input
                                                type="time"
                                                className="input"
                                                aria-label={t("profile.hours.windowStart", labelParams)}
                                                value={w.startTime}
                                                onChange={(e) => updateWindow(day, w.key, "startTime", e.target.value)}
                                                aria-invalid={error ? true : undefined}
                                                required
                                            />
                                            <span className="muted" aria-hidden>{t("profile.hours.to")}</span>
                                            <input
                                                type="time"
                                                className="input"
                                                aria-label={t("profile.hours.windowEnd", labelParams)}
                                                value={w.endTime}
                                                onChange={(e) => updateWindow(day, w.key, "endTime", e.target.value)}
                                                aria-invalid={error ? true : undefined}
                                                required
                                            />
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                aria-label={t("profile.hours.removeWindow", labelParams)}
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
                                aria-label={t("profile.hours.addHoursOn", { day: dayLabel(day) })}
                            >
                                <Plus size={16} aria-hidden /> {t("profile.hours.addHours")}
                            </Button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

const VerificationCard = ({ profile }) => {
    const { t } = useTranslation("doctor");
    const verifiedText = profile.verifiedAt
        ? t("profile.verification.verifiedOn", { date: formatDate(profile.verifiedAt) })
        : t("profile.verification.verified");
    const bookableText = profile.consultationFee
        ? t("profile.verification.bookableAtFee", { fee: formatCurrency(profile.consultationFee) })
        : t("profile.verification.bookable");

    return (
        <Card tight>
            <div className="row-between">
                <div className="stack-sm" style={{ gap: 2 }}>
                    <strong>{t("profile.verification.title")}</strong>
                    <span className="subtle">
                        {profile.isVerified
                            ? t("profile.verification.verifiedSummary", { verified: verifiedText, bookable: bookableText })
                            : t("profile.verification.unverified")}
                    </span>
                    {profile.verificationNote && !profile.isVerified && (
                        <span className="subtle">{t("profile.verification.note", { note: profile.verificationNote })}</span>
                    )}
                </div>
                <StatusBadge status={profile.verificationStatus} />
            </div>
        </Card>
    );
};

const ProfileForm = ({ profile, onSaved, justSaved }) => {
    const { t } = useTranslation("doctor");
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
        const found = validate(form, t);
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
                    <Alert tone="danger" title={errorCount ? t("rx.fixFieldsTitle") : t("profile.couldNotSave")}>
                        {save.error && !Object.keys(save.error.errors || {}).length
                            ? save.error.message
                            : errors.hospitalId || null}
                    </Alert>
                </div>
            )}

            <Card title={t("profile.practiceCard")}>
                <div className="stack">
                    <HospitalPicker
                        value={form.hospitalId}
                        onChange={(hospitalId) => update({ hospitalId })}
                        error={errors.hospitalId}
                    />
                    <div className="grid-2">
                        <TextField
                            label={t("profile.fields.specialization")}
                            placeholder={t("profile.fields.specializationPlaceholder")}
                            maxLength={100}
                            value={form.specialization}
                            onChange={set("specialization")}
                            error={errors.specialization}
                        />
                        <TextField
                            label={t("profile.fields.qualification")}
                            placeholder={t("profile.fields.qualificationPlaceholder")}
                            maxLength={200}
                            value={form.qualification}
                            onChange={set("qualification")}
                            error={errors.qualification}
                        />
                        <TextField
                            label={t("profile.fields.licenseNumber")}
                            hint={t("profile.fields.licenseNumberHint")}
                            maxLength={100}
                            value={form.licenseNumber}
                            onChange={set("licenseNumber")}
                            error={errors.licenseNumber}
                            autoComplete="off"
                        />
                        <TextField
                            label={t("profile.fields.hprId")}
                            hint={t("profile.fields.hprIdHint")}
                            placeholder="71-1234-5678-9012"
                            inputMode="numeric"
                            maxLength={20}
                            value={form.hprId}
                            onChange={set("hprId")}
                            error={errors.hprId}
                            autoComplete="off"
                        />
                        <TextField
                            label={t("profile.fields.experience")}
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
                            {t("profile.reverifyWarning")}
                        </Alert>
                    )}
                    <TextArea
                        label={t("profile.fields.bio")}
                        hint={t("profile.fields.bioHint", { count: 1000 - form.bio.length })}
                        maxLength={1000}
                        value={form.bio}
                        onChange={set("bio")}
                        error={errors.bio}
                    />
                </div>
            </Card>

            <Card title={t("profile.consultationCard")}>
                <div className="stack">
                    <div className="grid-2">
                        <TextField
                            label={t("profile.fields.fee")}
                            type="number"
                            min={0}
                            inputMode="numeric"
                            value={form.consultationFee}
                            onChange={set("consultationFee")}
                            error={errors.consultationFee}
                        />
                        <Select
                            label={t("profile.fields.slotLength")}
                            hint={t("profile.fields.slotLengthHint")}
                            value={form.slotDurationMinutes}
                            onChange={set("slotDurationMinutes")}
                            error={errors.slotDurationMinutes}
                            options={[...new Set([...SLOT_OPTIONS, Number(form.slotDurationMinutes)])]
                                .sort((a, b) => a - b)
                                .map((m) => ({ value: String(m), label: t("profile.fields.minutes", { count: m }) }))}
                        />
                        <Select
                            label={t("profile.fields.timeZone")}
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
                            {t("profile.offerVideo")}
                            <span className="subtle" style={{ display: "block" }}>
                                {t("profile.offerVideoHint")}
                            </span>
                        </span>
                    </label>
                    <h3>{t("profile.weeklyHours")}</h3>
                    <TimingsEditor
                        timings={form.timings}
                        errors={errors}
                        onChange={(timings) => update({ timings })}
                    />
                    {errors.consultationTimings && <Alert tone="danger">{errors.consultationTimings}</Alert>}
                </div>
            </Card>

            <Card title={t("profile.clinicCard")}>
                <div className="grid-2">
                    <TextField label={t("profile.fields.clinicName")} value={form.clinicName} onChange={set("clinicName")} />
                    <TextField label={t("profile.fields.street")} value={form.clinicStreet} onChange={set("clinicStreet")} />
                    <TextField label={t("profile.fields.city")} value={form.clinicCity} onChange={set("clinicCity")} />
                    <TextField label={t("profile.fields.state")} value={form.clinicState} onChange={set("clinicState")} />
                    <TextField
                        label={t("profile.fields.pinCode")}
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
                            <CheckCircle2 size={18} aria-hidden /> {isNew ? t("profile.created") : t("profile.allSaved")}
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
                        {t("profile.discard")}
                    </Button>
                )}
                <Button type="submit" loading={save.isPending && !confirming} disabled={!isNew && !dirty}>
                    {isNew ? t("verification.createProfile") : t("common:actions.saveChanges")}
                </Button>
            </div>

            {confirming && (
                <Modal
                    title={t("profile.reverify.title")}
                    onClose={() => setConfirming(false)}
                    footer={
                        <>
                            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={save.isPending}>
                                {t("profile.reverify.goBack")}
                            </Button>
                            <Button variant="danger" loading={save.isPending} onClick={doSave}>
                                {t("profile.reverify.confirm")}
                            </Button>
                        </>
                    }
                >
                    <p>
                        {payload.licenseNumber !== profile.licenseNumber
                            ? String(payload.hospitalId) !== String(profile.hospitalId)
                                ? t("profile.reverify.changedBoth")
                                : t("profile.reverify.changedLicense")
                            : t("profile.reverify.changedHospital")}
                    </p>
                    <p className="muted">{t("profile.reverify.consequence")}</p>
                </Modal>
            )}
        </form>
    );
};

export const ProfilePage = () => {
    const { t } = useTranslation("doctor");
    const profile = useProfile();
    const [justSaved, setJustSaved] = useState(false);

    return (
        <>
            <PageHeader
                title={profile.data === null ? t("profile.titleNew") : t("profile.title")}
                description={t("profile.description")}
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
