import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";

import i18n from "../../i18n";

import { useAuth } from "../../lib/auth";
import { Alert, Button, Select, TextField } from "../../components/ui";
import { homePathFor } from "../../lib/roles";
import { AuthLayout } from "./AuthLayout";

export const LoginPage = () => {
    const { t } = useTranslation("auth");
    const { login, status, user } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [form, setForm] = useState({ email: "", password: "" });
    const [error, setError] = useState(null);
    const [submitting, setSubmitting] = useState(false);

    if (status === "authenticated") {
        return <Navigate to={homePathFor(user.role)} replace />;
    }

    const onSubmit = async (event) => {
        event.preventDefault();
        setError(null);
        setSubmitting(true);

        try {
            const signedIn = await login(form.email, form.password);
            navigate(location.state?.from || homePathFor(signedIn.role), { replace: true });
        } catch (err) {
            setError(err.message);
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <AuthLayout title={t("login.title")} subtitle={t("login.subtitle")}>
            <form className="stack" onSubmit={onSubmit} noValidate>
                {error && <Alert tone="danger">{error}</Alert>}
                <TextField
                    label={t("fields.email")}
                    type="email"
                    autoComplete="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
                <TextField
                    label={t("fields.password")}
                    type="password"
                    autoComplete="current-password"
                    required
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
                <Button type="submit" block loading={submitting}>
                    {t("login.submit")}
                </Button>
            </form>
            <p className="muted">
                <Link to="/forgot-password">{t("login.forgotPassword")}</Link>
            </p>
            <p className="muted">
                <Trans t={t} i18nKey="login.newHere" components={{ registerLink: <Link to="/register" /> }} />
            </p>
        </AuthLayout>
    );
};

// Role choices on the register form; labels are translated at render time.
const ROLES = [
    { value: "PATIENT", labelKey: "register.roles.PATIENT" },
    { value: "DOCTOR", labelKey: "register.roles.DOCTOR" },
    { value: "HOSPITAL", labelKey: "register.roles.HOSPITAL" },
];

export const RegisterPage = () => {
    const { t } = useTranslation("auth");
    const { register, status, user } = useAuth();
    const navigate = useNavigate();
    const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", role: "PATIENT" });
    const [acceptPrivacyNotice, setAcceptPrivacyNotice] = useState(false);
    const [errors, setErrors] = useState({});
    const [error, setError] = useState(null);
    const [submitting, setSubmitting] = useState(false);

    if (status === "authenticated") {
        return <Navigate to={homePathFor(user.role)} replace />;
    }

    const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });

    const onSubmit = async (event) => {
        event.preventDefault();
        setError(null);
        setErrors({});

        if (!acceptPrivacyNotice) {
            setErrors({ acceptPrivacyNotice: t("register.consentRequired") });
            return;
        }

        setSubmitting(true);

        try {
            const created = await register({
                ...form,
                phone: form.phone || undefined,
                acceptPrivacyNotice: true,
                preferredLanguage: i18n.resolvedLanguage,
            });
            navigate(homePathFor(created.role), { replace: true });
        } catch (err) {
            setErrors(err.errors || {});
            setError(err.message);
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <AuthLayout title={t("register.title")} subtitle={t("register.subtitle")}>
            <form className="stack" onSubmit={onSubmit} noValidate>
                {error && <Alert tone="danger">{error}</Alert>}
                <Select
                    label={t("register.roleLabel")}
                    options={ROLES.map((role) => ({ value: role.value, label: t(role.labelKey) }))}
                    value={form.role}
                    onChange={set("role")}
                />
                <TextField label={t("fields.fullName")} autoComplete="name" value={form.name} onChange={set("name")} error={errors.name} required />
                <TextField label={t("fields.email")} type="email" autoComplete="email" value={form.email} onChange={set("email")} error={errors.email} required />
                <TextField label={t("fields.mobileOptional")} type="tel" autoComplete="tel" value={form.phone} onChange={set("phone")} error={errors.phone} />
                <TextField
                    label={t("fields.password")}
                    type="password"
                    autoComplete="new-password"
                    value={form.password}
                    onChange={set("password")}
                    error={errors.password}
                    hint={t("fields.passwordHint")}
                    required
                />
                {form.role !== "PATIENT" && (
                    <Alert tone="info">
                        {form.role === "DOCTOR"
                            ? t("register.doctorVerification")
                            : t("register.hospitalVerification")}
                    </Alert>
                )}
                <div className="stack-sm">
                    <label className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap", cursor: "pointer" }}>
                        <input
                            type="checkbox"
                            checked={acceptPrivacyNotice}
                            onChange={(e) => setAcceptPrivacyNotice(e.target.checked)}
                            aria-invalid={errors.acceptPrivacyNotice ? true : undefined}
                            style={{ marginTop: 4, width: 18, height: 18, flexShrink: 0 }}
                        />
                        <span>
                            <Trans
                                t={t}
                                i18nKey="register.consent"
                                components={{ noticeLink: <Link to="/privacy-notice" target="_blank" rel="noopener" /> }}
                            />
                        </span>
                    </label>
                    {errors.acceptPrivacyNotice && (
                        <span className="error" role="alert" style={{ color: "var(--danger-600)" }}>
                            {errors.acceptPrivacyNotice}
                        </span>
                    )}
                </div>
                <Button type="submit" block loading={submitting}>
                    {t("register.submit")}
                </Button>
            </form>
            <p className="muted">
                <Trans t={t} i18nKey="register.alreadyRegistered" components={{ loginLink: <Link to="/login" /> }} />
            </p>
        </AuthLayout>
    );
};
