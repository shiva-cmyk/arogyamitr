import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Building2, LocateFixed, Plus, ShieldAlert, ShieldCheck, ShieldX, Trash2, X } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import "./hospital.css";
import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { dayLabel } from "../../lib/labels";
import {
    Alert,
    Button,
    Card,
    PageHeader,
    Select,
    Spinner,
    ErrorState,
    TextArea,
    TextField,
} from "../../components/ui";
import { ConfirmDialog } from "./ConfirmDialog";
import { PROFILE_KEY, getDevicePosition, realCoordinates, useHospitalProfile } from "./hospitalApi";

const HOSPITAL_TYPES = ["GOVERNMENT", "PRIVATE", "MULTISPECIALTY", "SPECIALTY", "CLINIC"];
const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
// Suggestions are saved as typed into the hospital's profile (stored data
// shown to every patient), so they stay in English like other stored values.
const SPECIALIZATION_IDEAS = ["Emergency Medicine", "Cardiology", "Neurology", "Orthopaedics", "Paediatrics", "General Medicine"];
const FACILITY_IDEAS = ["24x7 ER", "ICU", "Trauma Centre", "Blood Bank", "Pharmacy", "Cath Lab", "CT Scan"];

const toForm = (hospital) => {
    const coordinates = realCoordinates(hospital?.location?.coordinates);
    return {
        hospitalName: hospital?.hospitalName || "",
        registrationNumber: hospital?.registrationNumber || "",
        hfrId: hospital?.hfrId || "",
        hospitalType: hospital?.hospitalType || "PRIVATE",
        description: hospital?.description || "",
        phone: hospital?.phone || "",
        email: hospital?.email || "",
        website: hospital?.website || "",
        street: hospital?.address?.street || "",
        city: hospital?.address?.city || "",
        state: hospital?.address?.state || "",
        postalCode: hospital?.address?.postalCode || "",
        country: hospital?.address?.country || "India",
        latitude: coordinates ? String(coordinates[1]) : "",
        longitude: coordinates ? String(coordinates[0]) : "",
        emergencyAvailable: Boolean(hospital?.emergencyAvailable),
        specializations: hospital?.specializations || [],
        facilities: hospital?.facilities || [],
        operatingHours: (hospital?.operatingHours || []).map(({ day, openTime, closeTime }) => ({ day, openTime, closeTime })),
    };
};

// Client-side checks that mirror the API, so mistakes show before saving.
const validate = (form, t) => {
    const errors = {};
    if (form.hospitalName.trim().length < 2) errors.hospitalName = t("profile.errors.hospitalNameRequired");
    if (form.registrationNumber.trim().length < 2) errors.registrationNumber = t("profile.errors.registrationRequired");
    if (form.hfrId.trim() && !/^IN\d{10}$/i.test(form.hfrId.trim())) errors.hfrId = t("profile.errors.hfrInvalid");

    const hasLat = form.latitude.trim() !== "";
    const hasLng = form.longitude.trim() !== "";
    const lat = Number(form.latitude);
    const lng = Number(form.longitude);

    if (hasLat || hasLng) {
        if (!hasLat || Number.isNaN(lat) || lat < -90 || lat > 90) errors.latitude = t("profile.errors.latitudeRange");
        if (!hasLng || Number.isNaN(lng) || lng < -180 || lng > 180) errors.longitude = t("profile.errors.longitudeRange");
    } else if (form.emergencyAvailable) {
        errors.location = t("profile.errors.locationRequired");
    }

    form.operatingHours.forEach((h, i) => {
        if (!h.openTime || !h.closeTime) errors[`operatingHours.${i}.time`] = t("profile.errors.hoursRequired");
    });

    return errors;
};

const toBody = (form) => {
    const optional = (value) => (value.trim() ? value.trim() : undefined);
    const body = {
        hospitalName: form.hospitalName.trim(),
        registrationNumber: form.registrationNumber.trim(),
        hfrId: form.hfrId.trim(),
        hospitalType: form.hospitalType,
        description: form.description.trim(),
        phone: form.phone.trim(),
        email: optional(form.email),
        website: form.website.trim(),
        address: {
            street: form.street.trim(),
            city: form.city.trim(),
            state: form.state.trim(),
            postalCode: form.postalCode.trim(),
            country: form.country.trim() || "India",
        },
        emergencyAvailable: form.emergencyAvailable,
        specializations: form.specializations,
        facilities: form.facilities,
        operatingHours: form.operatingHours,
    };

    if (form.latitude.trim() && form.longitude.trim()) {
        body.location = { type: "Point", coordinates: [Number(form.longitude), Number(form.latitude)] };
    }

    return body;
};

const ChipsInput = ({ name, label, values, onChange, ideas, error }) => {
    const { t } = useTranslation("hospital");
    const [draft, setDraft] = useState("");
    const inputId = `chips-${name}`;

    const add = (value) => {
        const clean = value.trim();
        if (clean && !values.some((v) => v.toLowerCase() === clean.toLowerCase())) onChange([...values, clean]);
        setDraft("");
    };

    const unused = ideas.filter((idea) => !values.some((v) => v.toLowerCase() === idea.toLowerCase()));

    return (
        <div className="field">
            <label htmlFor={inputId}>{label}</label>
            {values.length > 0 && (
                <ul className="row" style={{ listStyle: "none", padding: 0, margin: 0, gap: "var(--space-2)" }}>
                    {values.map((value) => (
                        <li key={value} className="chip">
                            {value}
                            <button
                                type="button"
                                aria-label={t("profile.chips.removeItem", { item: value })}
                                onClick={() => onChange(values.filter((v) => v !== value))}
                            >
                                <X size={14} />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <div className="row" style={{ flexWrap: "nowrap" }}>
                <input
                    id={inputId}
                    className="input"
                    value={draft}
                    placeholder={t("profile.chips.placeholder")}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === ",") {
                            e.preventDefault();
                            add(draft);
                        }
                    }}
                />
                <Button variant="secondary" onClick={() => add(draft)} disabled={!draft.trim()}>
                    {t("common:actions.add")}
                </Button>
            </div>
            {unused.length > 0 && (
                <div className="row" style={{ gap: "var(--space-2)" }}>
                    <span className="subtle">{t("profile.chips.suggestions")}</span>
                    {unused.map((idea) => (
                        <Button key={idea} variant="ghost" size="sm" onClick={() => add(idea)}>
                            <Plus size={14} aria-hidden /> {idea}
                        </Button>
                    ))}
                </div>
            )}
            {error && <span className="error" role="alert">{error}</span>}
        </div>
    );
};

const VERIFICATION = {
    VERIFIED: { tone: "success", icon: ShieldCheck, titleKey: "profile.verification.verifiedTitle", textKey: "profile.verification.verifiedText" },
    PENDING: { tone: "warning", icon: ShieldAlert, titleKey: "profile.verification.pendingTitle", textKey: "profile.verification.pendingText" },
    REJECTED: { tone: "danger", icon: ShieldX, titleKey: "profile.verification.rejectedTitle", textKey: "profile.verification.rejectedText" },
};

const VerificationCard = ({ hospital }) => {
    const { t } = useTranslation("hospital");
    const status = hospital.verificationStatus || (hospital.isVerified ? "VERIFIED" : "PENDING");
    const config = VERIFICATION[status] || {};

    return (
        <Alert tone={config.tone} icon={config.icon} title={config.titleKey ? t(config.titleKey) : undefined}>
            {config.textKey && t(config.textKey, { date: formatDate(hospital.verifiedAt) })}
            {hospital.verificationNote && (
                <div style={{ marginTop: 4 }}>
                    <Trans
                        t={t}
                        i18nKey="profile.verification.note"
                        values={{ note: hospital.verificationNote }}
                        components={{ strong: <strong /> }}
                    />
                </div>
            )}
        </Alert>
    );
};

const ProfileForm = ({ hospital }) => {
    const { t } = useTranslation("hospital");
    const queryClient = useQueryClient();
    const isNew = !hospital;
    const [form, setForm] = useState(() => toForm(hospital));
    const [clientErrors, setClientErrors] = useState({});
    const [locating, setLocating] = useState(false);
    const [locateError, setLocateError] = useState("");
    const [confirmRegChange, setConfirmRegChange] = useState(false);
    const [saved, setSaved] = useState(false);

    const save = useMutation({
        mutationFn: (body) => api("/hospitals/profile", { method: isNew ? "POST" : "PUT", body }),
        onSuccess: (data) => {
            setConfirmRegChange(false);
            setSaved(true);
            queryClient.setQueryData(PROFILE_KEY, data);
            return queryClient.invalidateQueries({ queryKey: ["hospital"] });
        },
    });

    const errors = { ...(save.error?.errors || {}), ...clientErrors };
    const set = (key) => (e) => {
        setSaved(false);
        setForm((f) => ({ ...f, [key]: e.target.value }));
    };
    const setValue = (key, value) => {
        setSaved(false);
        setForm((f) => ({ ...f, [key]: value }));
    };

    const registrationChanged =
        !isNew && form.registrationNumber.trim() !== (hospital.registrationNumber || "");

    const captureLocation = async () => {
        setLocating(true);
        setLocateError("");
        try {
            const [lng, lat] = await getDevicePosition(t);
            setForm((f) => ({ ...f, latitude: lat.toFixed(6), longitude: lng.toFixed(6) }));
            setSaved(false);
        } catch (error) {
            setLocateError(error.message);
        } finally {
            setLocating(false);
        }
    };

    const submit = (e) => {
        e?.preventDefault();
        const found = validate(form, t);
        setClientErrors(found);
        if (Object.keys(found).length > 0) return;

        if (registrationChanged && hospital.verificationStatus !== "REJECTED" && !confirmRegChange) {
            setConfirmRegChange(true);
            return;
        }
        save.mutate(toBody(form));
    };

    const hours = form.operatingHours;
    const setHours = (next) => setValue("operatingHours", next);
    const typeOptions = HOSPITAL_TYPES.map((value) => ({ value, label: t(`profile.hospitalTypes.${value}`) }));
    const dayOptions = DAYS.map((value) => ({ value, label: dayLabel(value) }));

    return (
        <form className="stack" onSubmit={submit} noValidate>
            <Card title={t("profile.details.title")}>
                <div className="stack">
                    <div className="grid-2">
                        <TextField
                            label={t("profile.details.hospitalName")}
                            value={form.hospitalName}
                            onChange={set("hospitalName")}
                            error={errors.hospitalName}
                            required
                        />
                        <TextField
                            label={t("profile.details.registrationNumber")}
                            value={form.registrationNumber}
                            onChange={set("registrationNumber")}
                            error={errors.registrationNumber}
                            hint={
                                registrationChanged
                                    ? t("profile.details.registrationHintChanged")
                                    : t("profile.details.registrationHint")
                            }
                            required
                        />
                        <TextField
                            label={t("profile.details.hfrId")}
                            value={form.hfrId}
                            onChange={set("hfrId")}
                            error={errors.hfrId}
                            placeholder={t("profile.details.hfrIdPlaceholder")}
                            hint={t("profile.details.hfrIdHint")}
                            autoComplete="off"
                        />
                        <Select
                            label={t("profile.details.type")}
                            options={typeOptions}
                            value={form.hospitalType}
                            onChange={set("hospitalType")}
                            error={errors.hospitalType}
                        />
                        <TextField label={t("profile.details.phone")} type="tel" value={form.phone} onChange={set("phone")} error={errors.phone} />
                        <TextField label={t("profile.details.email")} type="email" value={form.email} onChange={set("email")} error={errors.email} />
                        <TextField label={t("profile.details.website")} type="url" value={form.website} onChange={set("website")} error={errors.website} />
                    </div>
                    {registrationChanged && (
                        <Alert tone="warning" icon={ShieldAlert} title={t("profile.details.registrationChangedTitle")}>
                            {t("profile.details.registrationChangedBody")}
                        </Alert>
                    )}
                    <TextArea
                        label={t("profile.details.description")}
                        maxLength={1000}
                        value={form.description}
                        onChange={set("description")}
                        error={errors.description}
                    />
                </div>
            </Card>

            <Card title={t("profile.address.title")}>
                <div className="stack">
                    <div className="grid-2">
                        <TextField label={t("profile.address.street")} value={form.street} onChange={set("street")} />
                        <TextField label={t("profile.address.city")} value={form.city} onChange={set("city")} />
                        <TextField label={t("profile.address.state")} value={form.state} onChange={set("state")} />
                        <TextField label={t("profile.address.postalCode")} inputMode="numeric" value={form.postalCode} onChange={set("postalCode")} />
                        <TextField label={t("profile.address.country")} value={form.country} onChange={set("country")} />
                    </div>
                    <div className="stack-sm">
                        <strong>{t("profile.address.mapLocation")}</strong>
                        <p className="subtle">{t("profile.address.mapHint")}</p>
                        <div>
                            <Button variant="secondary" onClick={captureLocation} loading={locating}>
                                <LocateFixed size={18} aria-hidden /> {t("profile.address.useDeviceLocation")}
                            </Button>
                        </div>
                        {locateError && <p role="alert" style={{ color: "var(--danger-600)" }}>{locateError}</p>}
                        <div className="grid-2">
                            <TextField label={t("profile.address.latitude")} inputMode="decimal" placeholder="17.4126" value={form.latitude} onChange={set("latitude")} error={errors.latitude} />
                            <TextField label={t("profile.address.longitude")} inputMode="decimal" placeholder="78.4483" value={form.longitude} onChange={set("longitude")} error={errors.longitude} />
                        </div>
                        {errors.location && <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>{errors.location}</p>}
                    </div>
                </div>
            </Card>

            <Card title={t("profile.services.title")}>
                <div className="stack">
                    <label className="switch-row">
                        <input
                            type="checkbox"
                            checked={form.emergencyAvailable}
                            onChange={(e) => setValue("emergencyAvailable", e.target.checked)}
                        />
                        <span className="stack-sm" style={{ gap: 2 }}>
                            <strong>{t("profile.services.acceptSos")}</strong>
                            <span className="subtle">{t("profile.services.acceptSosHint")}</span>
                        </span>
                    </label>
                    <ChipsInput
                        name="specializations"
                        label={t("profile.services.specializations")}
                        values={form.specializations}
                        onChange={(v) => setValue("specializations", v)}
                        ideas={SPECIALIZATION_IDEAS}
                        error={errors.specializations}
                    />
                    <ChipsInput
                        name="facilities"
                        label={t("profile.services.facilities")}
                        values={form.facilities}
                        onChange={(v) => setValue("facilities", v)}
                        ideas={FACILITY_IDEAS}
                        error={errors.facilities}
                    />
                </div>
            </Card>

            <Card
                title={t("profile.hours.title")}
                actions={
                    hours.length < DAYS.length && (
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                                const day = DAYS.find((d) => !hours.some((h) => h.day === d));
                                setHours([...hours, { day, openTime: "09:00", closeTime: "18:00" }]);
                            }}
                        >
                            <Plus size={16} aria-hidden /> {t("profile.hours.addDay")}
                        </Button>
                    )
                }
            >
                {hours.length === 0 ? (
                    <p className="subtle">{t("profile.hours.empty")}</p>
                ) : (
                    <div className="stack-sm">
                        {hours.map((h, i) => (
                            <div key={i} className="stack-sm" style={{ borderBottom: "1px solid var(--border)", paddingBottom: "var(--space-3)" }}>
                                <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", alignItems: "end" }}>
                                    <Select
                                        label={t("profile.hours.day")}
                                        options={dayOptions}
                                        value={h.day}
                                        onChange={(e) => setHours(hours.map((x, j) => (j === i ? { ...x, day: e.target.value } : x)))}
                                        error={errors[`operatingHours.${i}.day`]}
                                    />
                                    <TextField
                                        label={t("profile.hours.opens")}
                                        type="time"
                                        value={h.openTime}
                                        onChange={(e) => setHours(hours.map((x, j) => (j === i ? { ...x, openTime: e.target.value } : x)))}
                                    />
                                    <TextField
                                        label={t("profile.hours.closes")}
                                        type="time"
                                        value={h.closeTime}
                                        onChange={(e) => setHours(hours.map((x, j) => (j === i ? { ...x, closeTime: e.target.value } : x)))}
                                    />
                                    <Button
                                        variant="ghost"
                                        onClick={() => setHours(hours.filter((_, j) => j !== i))}
                                        aria-label={t("profile.hours.removeDay", { day: dayLabel(h.day) })}
                                    >
                                        <Trash2 size={18} aria-hidden /> {t("common:actions.remove")}
                                    </Button>
                                </div>
                                {errors[`operatingHours.${i}.time`] && (
                                    <span className="error" role="alert" style={{ color: "var(--danger-600)", fontSize: "0.82rem" }}>
                                        {errors[`operatingHours.${i}.time`]}
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </Card>

            <div aria-live="polite" className="stack-sm">
                {Object.keys(clientErrors).length > 0 && (
                    <Alert tone="danger" title={t("profile.save.checkFields")} />
                )}
                {save.error && (
                    <Alert tone="danger" title={t("profile.save.failed")}>
                        {save.error.message}
                        {Object.keys(save.error.errors || {}).length > 0 && ` ${t("profile.save.seeHighlighted")}`}
                    </Alert>
                )}
                {saved && !save.isPending && (
                    <Alert tone="success" title={isNew ? t("profile.save.created") : t("profile.save.saved")} />
                )}
            </div>

            <div className="row" style={{ justifyContent: "flex-end" }}>
                <Button type="submit" size="lg" loading={save.isPending}>
                    {isNew ? t("profile.save.create") : t("common:actions.saveChanges")}
                </Button>
            </div>

            {confirmRegChange && (
                <ConfirmDialog
                    title={t("profile.regConfirm.title")}
                    confirmLabel={t("profile.regConfirm.confirm")}
                    pending={save.isPending}
                    error={save.error}
                    onConfirm={() => save.mutate(toBody(form))}
                    onClose={() => setConfirmRegChange(false)}
                >
                    <p>
                        <Trans t={t} i18nKey="profile.regConfirm.body" components={{ strong: <strong /> }} />
                    </p>
                </ConfirmDialog>
            )}
        </form>
    );
};

export const ProfilePage = () => {
    const { t } = useTranslation("hospital");
    const profile = useHospitalProfile();
    const missing = profile.error?.status === 404;

    return (
        <div className="stack hospital-page">
            <PageHeader title={t("profile.title")} description={t("profile.description")} />
            {profile.isPending ? (
                <Spinner label={t("common:state.loading")} />
            ) : profile.isError && !missing ? (
                <ErrorState error={profile.error} onRetry={() => profile.refetch()} />
            ) : (
                <>
                    {missing ? (
                        <Alert tone="info" icon={Building2} title={t("profile.createTitle")}>
                            {t("profile.createBody")}
                        </Alert>
                    ) : (
                        <VerificationCard hospital={profile.data} />
                    )}
                    <ProfileForm key={profile.data?._id || "new"} hospital={missing ? null : profile.data} />
                </>
            )}
        </div>
    );
};
