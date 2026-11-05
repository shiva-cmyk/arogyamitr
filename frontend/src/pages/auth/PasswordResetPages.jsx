import { useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { api } from "../../lib/api";
import { Alert, Button, TextField } from "../../components/ui";
import { AuthLayout } from "./AuthLayout";

export const ForgotPasswordPage = () => {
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
            <AuthLayout title="Check your email">
                <Alert tone="success" title="If that account exists, a link is on its way">
                    We sent a password reset link to <strong>{sent}</strong>. It works once and expires in 30 minutes.
                    If nothing arrives in a few minutes, check your spam folder or try again.
                </Alert>
                <p className="muted">
                    <Link to="/login">Back to sign in</Link>
                </p>
            </AuthLayout>
        );
    }

    return (
        <AuthLayout title="Forgot your password?" subtitle="Enter your account email and we'll send you a link to choose a new one.">
            <form className="stack" onSubmit={onSubmit} noValidate>
                {error && <Alert tone="danger">{error}</Alert>}
                <TextField
                    label="Email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    error={errors.email}
                    onChange={(e) => setEmail(e.target.value)}
                />
                <Button type="submit" block loading={submitting}>
                    Send reset link
                </Button>
            </form>
            <p className="muted">
                Remembered it? <Link to="/login">Sign in</Link>
            </p>
        </AuthLayout>
    );
};

// The token arrives in the URL fragment (#token=...), which browsers never
// send to servers or leak through the Referer header.
const tokenFromHash = (hash) => new URLSearchParams(hash.replace(/^#/, "")).get("token") || "";

export const ResetPasswordPage = () => {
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
            setErrors({ confirm: "The passwords don't match" });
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
            <AuthLayout title="Password changed">
                <Alert tone="success">
                    Your password has been reset and you've been signed out on all devices.
                </Alert>
                <Link className="btn btn-primary btn-block" to="/login">
                    Sign in
                </Link>
            </AuthLayout>
        );
    }

    if (!token) {
        return (
            <AuthLayout title="Reset link incomplete">
                <Alert tone="warning">
                    This page needs the link from your reset email. Open the link again, or request a new one.
                </Alert>
                <Link className="btn btn-secondary btn-block" to="/forgot-password">
                    Request a new link
                </Link>
            </AuthLayout>
        );
    }

    return (
        <AuthLayout title="Choose a new password" subtitle="You'll be signed out on every device, then you can sign in with the new password.">
            <form className="stack" onSubmit={onSubmit} noValidate>
                {error && (
                    <Alert tone="danger">
                        {error} {error.includes("expired") && <Link to="/forgot-password">Request a new link</Link>}
                    </Alert>
                )}
                <TextField
                    label="New password"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={form.password}
                    error={errors.password}
                    hint="At least 8 characters, with a letter and a number."
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
                <TextField
                    label="Confirm new password"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={form.confirm}
                    error={errors.confirm}
                    onChange={(e) => setForm({ ...form, confirm: e.target.value })}
                />
                <Button type="submit" block loading={submitting}>
                    Set new password
                </Button>
            </form>
        </AuthLayout>
    );
};
