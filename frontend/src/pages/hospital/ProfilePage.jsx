import { useState } from "react";
import { Building2, LocateFixed, Plus, ShieldAlert, ShieldCheck, ShieldX, Trash2, X } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import "./hospital.css";
import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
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
const validate = (form) => {
    const errors = {};
    if (form.hospitalName.trim().length < 2) errors.hospitalName = "Hospital name is required";
    if (form.registrationNumber.trim().length < 2) errors.registrationNumber = "Registration number is required";
    if (form.hfrId.trim() && !/^IN\d{10}$/i.test(form.hfrId.trim())) errors.hfrId = "HFR ID is IN followed by 10 digits, e.g. IN2910000123";

    const hasLat = form.latitude.trim() !== "";
    const hasLng = form.longitude.trim() !== "";
    const lat = Number(form.latitude);
    const lng = Number(form.longitude);

    if (hasLat || hasLng) {
        if (!hasLat || Number.isNaN(lat) || lat < -90 || lat > 90) errors.latitude = "Latitude must be between -90 and 90";
        if (!hasLng || Number.isNaN(lng) || lng < -180 || lng > 180) errors.longitude = "Longitude must be between -180 and 180";
    } else if (form.emergencyAvailable) {
        errors.location = "Emergency routing needs your hospital's location";
    }

    form.operatingHours.forEach((h, i) => {
        if (!h.openTime || !h.closeTime) errors[`operatingHours.${i}.time`] = "Open and close times are required";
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

const ChipsInput = ({ label, values, onChange, ideas, error }) => {
    const [draft, setDraft] = useState("");
    const inputId = `chips-${label.replace(/\W/g, "")}`;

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
                            <button type="button" aria-label={`Remove ${value}`} onClick={() => onChange(values.filter((v) => v !== value))}>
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
                    placeholder="Type and press Enter"
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === ",") {
                            e.preventDefault();
                            add(draft);
                        }
                    }}
                />
                <Button variant="secondary" onClick={() => add(draft)} disabled={!draft.trim()}>
                    Add
                </Button>
            </div>
            {unused.length > 0 && (
                <div className="row" style={{ gap: "var(--space-2)" }}>
                    <span className="subtle">Suggestions:</span>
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

const VerificationCard = ({ hospital }) => {
    const status = hospital.verificationStatus || (hospital.isVerified ? "VERIFIED" : "PENDING");
    const config = {
        VERIFIED: { tone: "success", icon: ShieldCheck, title: "Verified", text: `Verified on ${formatDate(hospital.verifiedAt)}. Your hospital receives SOS requests and appears to patients.` },
        PENDING: { tone: "warning", icon: ShieldAlert, title: "Verification pending", text: "An Arogya Mitra admin is checking your registration. Until then you won't receive emergencies or appear in search." },
        REJECTED: { tone: "danger", icon: ShieldX, title: "Verification rejected", text: "Fix the details below and save. Contact Arogya Mitra support if you think this is a mistake." },
    }[status] || {};

    return (
        <Alert tone={config.tone} icon={config.icon} title={config.title}>
            {config.text}
            {hospital.verificationNote && (
                <div style={{ marginTop: 4 }}>
                    <strong>Note:</strong> {hospital.verificationNote}
                </div>
            )}
        </Alert>
    );
};

const ProfileForm = ({ hospital }) => {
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
            const [lng, lat] = await getDevicePosition();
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
        const found = validate(form);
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

    return (
        <form className="stack" onSubmit={submit} noValidate>
            <Card title="Hospital details">
                <div className="stack">
                    <div className="grid-2">
                        <TextField label="Hospital name" value={form.hospitalName} onChange={set("hospitalName")} error={errors.hospitalName} required />
                        <TextField
                            label="Registration number"
                            value={form.registrationNumber}
                            onChange={set("registrationNumber")}
                            error={errors.registrationNumber}
                            hint={
                                registrationChanged
                                    ? "Changing this resets verification: you'll stop receiving emergencies until re-approved."
                                    : "As issued by the state health authority."
                            }
                            required
                        />
                        <TextField
                            label="HFR ID (optional)"
                            value={form.hfrId}
                            onChange={set("hfrId")}
                            error={errors.hfrId}
                            placeholder="IN2910000123"
                            hint="Your ABDM Health Facility Registry ID."
                            autoComplete="off"
                        />
                        <Select label="Type" options={HOSPITAL_TYPES} value={form.hospitalType} onChange={set("hospitalType")} error={errors.hospitalType} />
                        <TextField label="Phone" type="tel" value={form.phone} onChange={set("phone")} error={errors.phone} />
                        <TextField label="Email" type="email" value={form.email} onChange={set("email")} error={errors.email} />
                        <TextField label="Website" type="url" value={form.website} onChange={set("website")} error={errors.website} />
                    </div>
                    {registrationChanged && (
                        <Alert tone="warning" icon={ShieldAlert} title="Registration number changed">
                            Saving will reset your verification to Pending. Patients won&apos;t be able to send you SOS
                            requests until an admin approves it again.
                        </Alert>
                    )}
                    <TextArea label="Description" maxLength={1000} value={form.description} onChange={set("description")} error={errors.description} />
                </div>
            </Card>

            <Card title="Address and location">
                <div className="stack">
                    <div className="grid-2">
                        <TextField label="Street" value={form.street} onChange={set("street")} />
                        <TextField label="City" value={form.city} onChange={set("city")} />
                        <TextField label="State" value={form.state} onChange={set("state")} />
                        <TextField label="PIN code" inputMode="numeric" value={form.postalCode} onChange={set("postalCode")} />
                        <TextField label="Country" value={form.country} onChange={set("country")} />
                    </div>
                    <div className="stack-sm">
                        <strong>Map location</strong>
                        <p className="subtle">
                            Used to route nearby SOS requests to you. Capture it from a device inside the hospital, or
                            enter the coordinates.
                        </p>
                        <div>
                            <Button variant="secondary" onClick={captureLocation} loading={locating}>
                                <LocateFixed size={18} aria-hidden /> Use this device&apos;s location
                            </Button>
                        </div>
                        {locateError && <p role="alert" style={{ color: "var(--danger-600)" }}>{locateError}</p>}
                        <div className="grid-2">
                            <TextField label="Latitude" inputMode="decimal" placeholder="17.4126" value={form.latitude} onChange={set("latitude")} error={errors.latitude} />
                            <TextField label="Longitude" inputMode="decimal" placeholder="78.4483" value={form.longitude} onChange={set("longitude")} error={errors.longitude} />
                        </div>
                        {errors.location && <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>{errors.location}</p>}
                    </div>
                </div>
            </Card>

            <Card title="Emergency and services">
                <div className="stack">
                    <label className="switch-row">
                        <input
                            type="checkbox"
                            checked={form.emergencyAvailable}
                            onChange={(e) => setValue("emergencyAvailable", e.target.checked)}
                        />
                        <span className="stack-sm" style={{ gap: 2 }}>
                            <strong>Accept emergency (SOS) requests</strong>
                            <span className="subtle">
                                Patients nearby can be routed to you. Keep the Emergency console open and staffed while
                                this is on.
                            </span>
                        </span>
                    </label>
                    <ChipsInput
                        label="Specializations"
                        values={form.specializations}
                        onChange={(v) => setValue("specializations", v)}
                        ideas={SPECIALIZATION_IDEAS}
                        error={errors.specializations}
                    />
                    <ChipsInput
                        label="Facilities"
                        values={form.facilities}
                        onChange={(v) => setValue("facilities", v)}
                        ideas={FACILITY_IDEAS}
                        error={errors.facilities}
                    />
                </div>
            </Card>

            <Card
                title="Operating hours"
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
                            <Plus size={16} aria-hidden /> Add day
                        </Button>
                    )
                }
            >
                {hours.length === 0 ? (
                    <p className="subtle">No hours listed. Add the days your OPD is open.</p>
                ) : (
                    <div className="stack-sm">
                        {hours.map((h, i) => (
                            <div key={i} className="stack-sm" style={{ borderBottom: "1px solid var(--border)", paddingBottom: "var(--space-3)" }}>
                                <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", alignItems: "end" }}>
                                    <Select
                                        label="Day"
                                        options={DAYS}
                                        value={h.day}
                                        onChange={(e) => setHours(hours.map((x, j) => (j === i ? { ...x, day: e.target.value } : x)))}
                                        error={errors[`operatingHours.${i}.day`]}
                                    />
                                    <TextField
                                        label="Opens"
                                        type="time"
                                        value={h.openTime}
                                        onChange={(e) => setHours(hours.map((x, j) => (j === i ? { ...x, openTime: e.target.value } : x)))}
                                    />
                                    <TextField
                                        label="Closes"
                                        type="time"
                                        value={h.closeTime}
                                        onChange={(e) => setHours(hours.map((x, j) => (j === i ? { ...x, closeTime: e.target.value } : x)))}
                                    />
                                    <Button variant="ghost" onClick={() => setHours(hours.filter((_, j) => j !== i))} aria-label={`Remove ${h.day}`}>
                                        <Trash2 size={18} aria-hidden /> Remove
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
                    <Alert tone="danger" title="Check the highlighted fields before saving" />
                )}
                {save.error && (
                    <Alert tone="danger" title="Couldn't save">
                        {save.error.message}
                        {Object.keys(save.error.errors || {}).length > 0 && " See the highlighted fields."}
                    </Alert>
                )}
                {saved && !save.isPending && <Alert tone="success" title={isNew ? "Profile created" : "Changes saved"} />}
            </div>

            <div className="row" style={{ justifyContent: "flex-end" }}>
                <Button type="submit" size="lg" loading={save.isPending}>
                    {isNew ? "Create profile" : "Save changes"}
                </Button>
            </div>

            {confirmRegChange && (
                <ConfirmDialog
                    title="Change registration number?"
                    confirmLabel="Save and re-verify"
                    pending={save.isPending}
                    error={save.error}
                    onConfirm={() => save.mutate(toBody(form))}
                    onClose={() => setConfirmRegChange(false)}
                >
                    <p>
                        Your hospital will go back to <strong>Pending verification</strong>. Until an admin approves it,
                        you won&apos;t receive SOS requests, appear in search, or be able to verify doctors.
                    </p>
                </ConfirmDialog>
            )}
        </form>
    );
};

export const ProfilePage = () => {
    const profile = useHospitalProfile();
    const missing = profile.error?.status === 404;

    return (
        <div className="stack hospital-page">
            <PageHeader
                title="Hospital profile"
                description="What patients and the Arogya Mitra team see about your hospital."
            />
            {profile.isPending ? (
                <Spinner />
            ) : profile.isError && !missing ? (
                <ErrorState error={profile.error} onRetry={() => profile.refetch()} />
            ) : (
                <>
                    {missing ? (
                        <Alert tone="info" icon={Building2} title="Create your hospital profile">
                            After you save, an Arogya Mitra admin verifies your registration. Verified hospitals receive
                            SOS requests and appear to patients.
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
