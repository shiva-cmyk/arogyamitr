import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, X } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { ageFrom, formatDate } from "../../lib/format";
import { bloodGroupLabel, genderLabel } from "../../lib/labels";
import {
    Alert,
    Badge,
    Button,
    Card,
    MedicalDisclaimer,
    PageHeader,
    QueryState,
    Select,
    TextArea,
    TextField,
} from "../../components/ui";
import { fieldErrors, keys, useProfile } from "./patientData";
import { AbhaCard } from "./AbhaCard";

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const GENDERS = ["FEMALE", "MALE", "OTHER"];

const toDateInput = (value) => (value ? String(value).slice(0, 10) : "");

const toForm = (profile) => ({
    dateOfBirth: toDateInput(profile?.dateOfBirth),
    gender: profile?.gender || "",
    bloodGroup: profile?.bloodGroup || "",
    height: profile?.height ?? "",
    weight: profile?.weight ?? "",
    address: {
        street: profile?.address?.street || "",
        city: profile?.address?.city || "",
        state: profile?.address?.state || "",
        postalCode: profile?.address?.postalCode || "",
        country: profile?.address?.country || "India",
    },
    emergencyContact: {
        name: profile?.emergencyContact?.name || "",
        relationship: profile?.emergencyContact?.relationship || "",
        phone: profile?.emergencyContact?.phone || "",
    },
    allergies: profile?.allergies || [],
    medicalHistory: (profile?.medicalHistory || []).map((item) => ({
        condition: item.condition || "",
        diagnosedDate: toDateInput(item.diagnosedDate),
        notes: item.notes || "",
    })),
});

const validate = (t, form) => {
    const errors = {};
    const phone = form.emergencyContact.phone.replace(/[\s-]/g, "");

    if (form.dateOfBirth && new Date(form.dateOfBirth) > new Date()) {
        errors.dateOfBirth = t("profile.errors.dobFuture");
    }
    if (form.height !== "" && !(Number(form.height) > 0 && Number(form.height) < 300)) {
        errors.height = t("profile.errors.height");
    }
    if (form.weight !== "" && !(Number(form.weight) > 0 && Number(form.weight) < 500)) {
        errors.weight = t("profile.errors.weight");
    }
    if (phone && !/^\+?\d{8,15}$/.test(phone)) {
        errors["emergencyContact.phone"] = t("profile.errors.phone");
    }
    if (form.address.postalCode && !/^\d{6}$/.test(form.address.postalCode.trim())) {
        errors["address.postalCode"] = t("profile.errors.pin");
    }

    return errors;
};

// Only send fields that have values, so blanks never overwrite with "".
const toPayload = (form) => {
    const payload = {
        address: form.address,
        emergencyContact: form.emergencyContact,
        allergies: form.allergies,
        medicalHistory: form.medicalHistory
            .filter((item) => item.condition.trim())
            .map((item) => ({
                condition: item.condition.trim(),
                diagnosedDate: item.diagnosedDate || undefined,
                notes: item.notes.trim() || undefined,
            })),
    };

    if (form.dateOfBirth) payload.dateOfBirth = form.dateOfBirth;
    if (form.gender) payload.gender = form.gender;
    if (form.bloodGroup) payload.bloodGroup = form.bloodGroup;
    if (form.height !== "") payload.height = Number(form.height);
    if (form.weight !== "") payload.weight = Number(form.weight);

    return payload;
};

const AllergyEditor = ({ allergies, onChange }) => {
    const { t } = useTranslation("patient");
    const [draft, setDraft] = useState("");

    const add = () => {
        const value = draft.trim();
        if (value && !allergies.some((a) => a.toLowerCase() === value.toLowerCase())) {
            onChange([...allergies, value]);
        }
        setDraft("");
    };

    return (
        <div className="stack-sm">
            <div className="row" style={{ alignItems: "flex-end" }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                    <TextField
                        label={t("profile.allergies.add")}
                        hint={t("profile.allergies.hint")}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") {
                                e.preventDefault();
                                add();
                            }
                        }}
                    />
                </div>
                <Button variant="secondary" onClick={add} disabled={!draft.trim()}>
                    <Plus size={16} aria-hidden /> {t("common:actions.add")}
                </Button>
            </div>
            {allergies.length === 0 ? (
                <p className="subtle">{t("profile.allergies.none")}</p>
            ) : (
                <ul className="row" style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label={t("profile.allergies.title")}>
                    {allergies.map((allergy) => (
                        <li key={allergy}>
                            <Badge tone="danger">
                                {allergy}
                                <button
                                    type="button"
                                    onClick={() => onChange(allergies.filter((a) => a !== allergy))}
                                    aria-label={t("profile.allergies.remove", { item: allergy })}
                                    style={{ border: 0, background: "none", color: "inherit", cursor: "pointer", padding: 0, display: "inline-flex" }}
                                >
                                    <X size={14} aria-hidden />
                                </button>
                            </Badge>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

const ConditionEditor = ({ conditions, onChange }) => {
    const { t } = useTranslation("patient");
    const update = (index, field, value) =>
        onChange(conditions.map((item, i) => (i === index ? { ...item, [field]: value } : item)));

    return (
        <div className="stack">
            {conditions.length === 0 && <p className="subtle">{t("profile.conditions.none")}</p>}
            {conditions.map((item, index) => (
                <fieldset
                    key={index}
                    className="stack-sm card card-tight"
                    style={{ margin: 0, minWidth: 0 }}
                >
                    <legend className="visually-hidden">{t("profile.conditions.legend", { number: index + 1 })}</legend>
                    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
                        <TextField
                            label={t("profile.conditions.condition")}
                            value={item.condition}
                            onChange={(e) => update(index, "condition", e.target.value)}
                            placeholder={t("profile.conditions.placeholder")}
                        />
                        <TextField
                            label={t("profile.conditions.diagnosedOn")}
                            type="date"
                            max={new Date().toISOString().slice(0, 10)}
                            value={item.diagnosedDate}
                            onChange={(e) => update(index, "diagnosedDate", e.target.value)}
                        />
                    </div>
                    <TextField
                        label={t("profile.conditions.notes")}
                        value={item.notes}
                        onChange={(e) => update(index, "notes", e.target.value)}
                        placeholder={t("common:state.optional")}
                    />
                    <div>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onChange(conditions.filter((_, i) => i !== index))}
                        >
                            <X size={14} aria-hidden />{" "}
                            {item.condition
                                ? t("profile.conditions.remove", { item: item.condition })
                                : t("profile.conditions.removeUnnamed")}
                        </Button>
                    </div>
                </fieldset>
            ))}
            <div>
                <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onChange([...conditions, { condition: "", diagnosedDate: "", notes: "" }])}
                >
                    <Plus size={16} aria-hidden /> {t("profile.conditions.add")}
                </Button>
            </div>
        </div>
    );
};

const ProfileForm = ({ profile }) => {
    const { t } = useTranslation("patient");
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const isNew = !profile;
    const [form, setForm] = useState(() => toForm(profile));
    const [clientErrors, setClientErrors] = useState({});
    const [saved, setSaved] = useState(false);

    const save = useMutation({
        mutationFn: (payload) =>
            api("/patients/profile", { method: isNew ? "POST" : "PUT", body: payload }),
        onSuccess: (data) => {
            queryClient.setQueryData(keys.profile, data);
            queryClient.invalidateQueries({ queryKey: ["patient"] });
            setSaved(true);
            if (isNew) navigate("/patient", { replace: true });
        },
    });

    const errors = { ...fieldErrors(save.error), ...clientErrors };

    const set = (field, value) => {
        setSaved(false);
        setForm((current) => ({ ...current, [field]: value }));
    };
    const setNested = (group, field, value) => {
        setSaved(false);
        setForm((current) => ({ ...current, [group]: { ...current[group], [field]: value } }));
    };

    const onSubmit = (event) => {
        event.preventDefault();
        const found = validate(t, form);
        setClientErrors(found);
        if (Object.keys(found).length === 0) save.mutate(toPayload(form));
    };

    const age = ageFrom(form.dateOfBirth);

    return (
        <form className="stack" onSubmit={onSubmit} noValidate>
            <Card title={t("profile.basic.title")}>
                <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
                    <TextField
                        label={t("profile.basic.dob")}
                        type="date"
                        max={new Date().toISOString().slice(0, 10)}
                        value={form.dateOfBirth}
                        onChange={(e) => set("dateOfBirth", e.target.value)}
                        hint={age !== null && form.dateOfBirth ? t("profile.basic.age", { count: age }) : undefined}
                        error={errors.dateOfBirth}
                    />
                    <Select
                        label={t("profile.basic.gender")}
                        options={GENDERS.map((value) => ({ value, label: genderLabel(value) }))}
                        placeholder={t("profile.basic.select")}
                        value={form.gender}
                        onChange={(e) => set("gender", e.target.value)}
                        error={errors.gender}
                    />
                    <Select
                        label={t("profile.basic.bloodGroup")}
                        options={BLOOD_GROUPS.map((g) => ({ value: g, label: bloodGroupLabel(g) }))}
                        placeholder={t("profile.basic.notKnown")}
                        value={form.bloodGroup}
                        onChange={(e) => set("bloodGroup", e.target.value)}
                        error={errors.bloodGroup}
                    />
                    <TextField
                        label={t("profile.basic.height")}
                        type="number"
                        inputMode="decimal"
                        min="1"
                        value={form.height}
                        onChange={(e) => set("height", e.target.value)}
                        error={errors.height}
                    />
                    <TextField
                        label={t("profile.basic.weight")}
                        type="number"
                        inputMode="decimal"
                        min="1"
                        value={form.weight}
                        onChange={(e) => set("weight", e.target.value)}
                        error={errors.weight}
                    />
                </div>
            </Card>

            <Card title={t("profile.emergency.title")}>
                <p className="muted" style={{ marginBottom: "var(--space-3)" }}>
                    {t("profile.emergency.body")}
                </p>
                <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
                    <TextField
                        label={t("profile.emergency.name")}
                        autoComplete="off"
                        value={form.emergencyContact.name}
                        onChange={(e) => setNested("emergencyContact", "name", e.target.value)}
                    />
                    <TextField
                        label={t("profile.emergency.relationship")}
                        placeholder={t("profile.emergency.relationshipPlaceholder")}
                        value={form.emergencyContact.relationship}
                        onChange={(e) => setNested("emergencyContact", "relationship", e.target.value)}
                    />
                    <TextField
                        label={t("profile.emergency.phone")}
                        type="tel"
                        inputMode="tel"
                        autoComplete="off"
                        value={form.emergencyContact.phone}
                        onChange={(e) => setNested("emergencyContact", "phone", e.target.value)}
                        error={errors["emergencyContact.phone"]}
                    />
                </div>
            </Card>

            <Card title={t("profile.allergies.title")}>
                <AllergyEditor allergies={form.allergies} onChange={(value) => set("allergies", value)} />
                {errors.allergies && <p className="error" role="alert" style={{ color: "var(--danger-600)" }}>{errors.allergies}</p>}
            </Card>

            <Card title={t("profile.conditions.title")}>
                <ConditionEditor
                    conditions={form.medicalHistory}
                    onChange={(value) => set("medicalHistory", value)}
                />
                {errors.medicalHistory && <p className="error" role="alert" style={{ color: "var(--danger-600)" }}>{errors.medicalHistory}</p>}
            </Card>

            <Card title={t("profile.address.title")}>
                <div className="stack">
                    <TextArea
                        label={t("profile.address.street")}
                        style={{ minHeight: 60 }}
                        value={form.address.street}
                        onChange={(e) => setNested("address", "street", e.target.value)}
                    />
                    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
                        <TextField
                            label={t("profile.address.city")}
                            value={form.address.city}
                            onChange={(e) => setNested("address", "city", e.target.value)}
                        />
                        <TextField
                            label={t("profile.address.state")}
                            value={form.address.state}
                            onChange={(e) => setNested("address", "state", e.target.value)}
                        />
                        <TextField
                            label={t("profile.address.pin")}
                            inputMode="numeric"
                            value={form.address.postalCode}
                            onChange={(e) => setNested("address", "postalCode", e.target.value)}
                            error={errors["address.postalCode"]}
                        />
                        <TextField
                            label={t("profile.address.country")}
                            value={form.address.country}
                            onChange={(e) => setNested("address", "country", e.target.value)}
                        />
                    </div>
                </div>
            </Card>

            {save.isError && (
                <Alert tone="danger" title={t("profile.saveFailed")}>
                    {save.error.message}
                </Alert>
            )}
            {Object.keys(clientErrors).length > 0 && (
                <Alert tone="danger" title={t("profile.fixFields")} />
            )}
            {saved && !isNew && <Alert tone="success" title={t("profile.saved")} />}

            <div className="row" style={{ justifyContent: "flex-end" }}>
                <Button type="submit" size="lg" loading={save.isPending}>
                    {isNew ? t("profile.create") : t("common:actions.saveChanges")}
                </Button>
            </div>
        </form>
    );
};

export const ProfilePage = () => {
    const { t } = useTranslation("patient");
    const profile = useProfile();

    return (
        <div className="stack">
            <PageHeader
                title={profile.data === null ? t("profile.titleCreate") : t("profile.titleEdit")}
                description={t("profile.description")}
            />
            <QueryState query={profile} isEmpty={() => false}>
                {(data) => (
                    <>
                        {data && (
                            <p className="subtle">{t("profile.lastUpdated", { date: formatDate(data.updatedAt) })}</p>
                        )}
                        {data && <AbhaCard />}
                        <ProfileForm key={data?._id || "new"} profile={data} />
                    </>
                )}
            </QueryState>
            <MedicalDisclaimer />
        </div>
    );
};
