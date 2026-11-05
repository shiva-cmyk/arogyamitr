import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { Alert, Button, TextField } from "../../components/ui";
import { AuthLayout } from "./AuthLayout";

export const ForgotPasswordPage = () => {
    const { t } = useTranslation("auth");
    const [email, setEmail] = useState("");
    const [errors, setErrors] = useState({});
    const [error, setError] = useState(null);
    const [sent, setSent] = useState(null);
    const [submitting, setSubmitting] = useState(false);

    const onSubmit = async (event) => {
        event.preventDefault();
        setError(null);
        setErrors({});
        setSubmitting(true);

        try {
            await api("/auth/password-reset/request", { method: "POST", body: { email } });
            setSent(email);
        } catch (err) {
            setErrors(err.errors || {});
            setError(err.message);
        } finally {
            setSubmitting(false);
        }
    };

    if (sent) {
        return (
            <AuthLayout title={t("forgot.sentTitle")}>
                <Alert tone="success" title={t("forgot.sentAlertTitle")}>
                    <Trans t={t} i18nKey="forgot.sentBody" values={{ email: sent }} components={{ strong: <strong /> }} />
                </Alert>
                <p className="muted">
                    <Link to="/login">{t("forgot.backToSignIn")}</Link>
                </p>
            </AuthLayout>
        );
    }

    return (
        <AuthLayout title={t("forgot.title")} subtitle={t("forgot.subtitle")}>
            <form className="stack" onSubmit={onSubmit} noValidate>
                {error && <Alert tone="danger">{error}</Alert>}
                <TextField
                    label={t("fields.email")}
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    error={errors.email}
                    onChange={(e) => setEmail(e.target.value)}
                />
                <Button type="submit" block loading={submitting}>
                    {t("forgot.submit")}
                </Button>
            </form>
            <p className="muted">
                <Trans t={t} i18nKey="forgot.remembered" components={{ loginLink: <Link to="/login" /> }} />
            </p>
        </AuthLayout>
    );
};

// The token arrives in the URL fragment (#token=...), which browsers never
// send to servers or leak through the Referer header.
const tokenFromHash = (hash) => new URLSearchParams(hash.replace(/^#/, "")).get("token") || "";

export const ResetPasswordPage = () => {
    const { t } = useTranslation("auth");
    const location = useLocation();
    const [token] = useState(() => tokenFromHash(location.hash));
    const [form, setForm] = useState({ password: "", confirm: "" });
    const [errors, setErrors] = useState({});
    const [error, setError] = useState(null);
    const [done, setDone] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const onSubmit = async (event) => {
        event.preventDefault();
        setError(null);

        if (form.password !== form.confirm) {
            setErrors({ confirm: t("reset.mismatch") });
            return;
        }

        setErrors({});
        setSubmitting(true);

        try {
            await api("/auth/password-reset/confirm", {
                method: "POST",
                body: { token, password: form.password },
            });
            // Drop the used token from the address bar and history.
            window.history.replaceState(null, "", location.pathname);
            setDone(true);
        } catch (err) {
            setErrors(err.errors || {});
            setError(err.message);
        } finally {
            setSubmitting(false);
        }
    };

    if (done) {
        return (
            <AuthLayout title={t("reset.doneTitle")}>
                <Alert tone="success">{t("reset.doneBody")}</Alert>
                <Link className="btn btn-primary btn-block" to="/login">
                    {t("login.submit")}
                </Link>
            </AuthLayout>
        );
    }

    if (!token) {
        return (
            <AuthLayout title={t("reset.missingTokenTitle")}>
                <Alert tone="warning">{t("reset.missingTokenBody")}</Alert>
                <Link className="btn btn-secondary btn-block" to="/forgot-password">
                    {t("reset.requestNewLink")}
                </Link>
            </AuthLayout>
        );
    }

    return (
        <AuthLayout title={t("reset.title")} subtitle={t("reset.subtitle")}>
            <form className="stack" onSubmit={onSubmit} noValidate>
                {error && (
                    <Alert tone="danger">
                        {error} {error.includes("expired") && <Link to="/forgot-password">{t("reset.requestNewLink")}</Link>}
                    </Alert>
                )}
                <TextField
                    label={t("fields.newPassword")}
                    type="password"
                    autoComplete="new-password"
                    required
                    value={form.password}
                    error={errors.password}
                    hint={t("fields.passwordHint")}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
                <TextField
                    label={t("fields.confirmNewPassword")}
                    type="password"
                    autoComplete="new-password"
                    required
                    value={form.confirm}
                    error={errors.confirm}
                    onChange={(e) => setForm({ ...form, confirm: e.target.value })}
                />
                <Button type="submit" block loading={submitting}>
                    {t("reset.submit")}
                </Button>
            </form>
        </AuthLayout>
    );
};
