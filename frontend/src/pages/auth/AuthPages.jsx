import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../../lib/auth";
import { Alert, Button, Select, TextField } from "../../components/ui";
import { homePathFor } from "../../lib/roles";
import { AuthLayout } from "./AuthLayout";

export const LoginPage = () => {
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
        <AuthLayout title="Welcome back" subtitle="Sign in to your health account.">
            <form className="stack" onSubmit={onSubmit} noValidate>
                {error && <Alert tone="danger">{error}</Alert>}
                <TextField
                    label="Email"
                    type="email"
                    autoComplete="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
                <TextField
                    label="Password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
                <Button type="submit" block loading={submitting}>
                    Sign in
                </Button>
            </form>
            <p className="muted">
                <Link to="/forgot-password">Forgot your password?</Link>
            </p>
            <p className="muted">
                New here? <Link to="/register">Create an account</Link>
            </p>
        </AuthLayout>
    );
};

const ROLES = [
    { value: "PATIENT", label: "Patient: manage my health" },
    { value: "DOCTOR", label: "Doctor: care for patients" },
    { value: "HOSPITAL", label: "Hospital: run emergency and appointments" },
];

export const RegisterPage = () => {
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
            setErrors({ acceptPrivacyNotice: "Please read and accept the privacy notice to continue" });
            return;
        }

        setSubmitting(true);

        try {
            const created = await register({ ...form, phone: form.phone || undefined, acceptPrivacyNotice: true });
            navigate(homePathFor(created.role), { replace: true });
        } catch (err) {
            setErrors(err.errors || {});
            setError(err.message);
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <AuthLayout title="Create your account" subtitle="Your health records stay private and in your control.">
            <form className="stack" onSubmit={onSubmit} noValidate>
                {error && <Alert tone="danger">{error}</Alert>}
                <Select label="I am a" options={ROLES} value={form.role} onChange={set("role")} />
                <TextField label="Full name" autoComplete="name" value={form.name} onChange={set("name")} error={errors.name} required />
                <TextField label="Email" type="email" autoComplete="email" value={form.email} onChange={set("email")} error={errors.email} required />
                <TextField label="Mobile number (optional)" type="tel" autoComplete="tel" value={form.phone} onChange={set("phone")} error={errors.phone} />
                <TextField
                    label="Password"
                    type="password"
                    autoComplete="new-password"
                    value={form.password}
                    onChange={set("password")}
                    error={errors.password}
                    hint="At least 8 characters, with a letter and a number."
                    required
                />
                {form.role !== "PATIENT" && (
                    <Alert tone="info">
                        {form.role === "DOCTOR"
                            ? "Your profile will be verified by your hospital before patients can book you."
                            : "Your hospital will be verified by Arogya Mitra before it receives patients or emergencies."}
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
                            I have read the{" "}
                            <Link to="/privacy-notice" target="_blank" rel="noopener">
                                privacy notice
                            </Link>{" "}
                            and agree to Arogya Mitra processing my personal and health data as it describes.
                        </span>
                    </label>
                    {errors.acceptPrivacyNotice && (
                        <span className="error" role="alert" style={{ color: "var(--danger-600)" }}>
                            {errors.acceptPrivacyNotice}
                        </span>
                    )}
                </div>
                <Button type="submit" block loading={submitting}>
                    Create account
                </Button>
            </form>
            <p className="muted">
                Already registered? <Link to="/login">Sign in</Link>
            </p>
        </AuthLayout>
    );
};
