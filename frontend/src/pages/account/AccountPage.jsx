import { useState } from "react";
import { Link } from "react-router-dom";
import { KeyRound, LogOut, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDateTime, formatRelative } from "../../lib/format";
import {
    Alert,
    Badge,
    Button,
    Card,
    EmptyState,
    Modal,
    PageHeader,
    QueryState,
    TextField,
} from "../../components/ui";

const SESSIONS_KEY = ["auth", "sessions"];

const ChangePassword = () => {
    const { startSession } = useAuth();
    const queryClient = useQueryClient();
    const empty = { currentPassword: "", newPassword: "", confirm: "" };
    const [form, setForm] = useState(empty);
    const [localErrors, setLocalErrors] = useState({});

    const change = useMutation({
        mutationFn: () =>
            api("/auth/password", {
                method: "PUT",
                body: { currentPassword: form.currentPassword, newPassword: form.newPassword },
            }),
        onSuccess: (data) => {
            // Every old session is gone; carry on with the new one.
            startSession(data);
            setForm(empty);
            queryClient.invalidateQueries({ queryKey: SESSIONS_KEY });
        },
    });

    const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });

    const submit = (event) => {
        event.preventDefault();
        if (form.newPassword !== form.confirm) {
            setLocalErrors({ confirm: "The new passwords don't match" });
            return;
        }
        setLocalErrors({});
        change.mutate();
    };

    const errors = { ...(change.error?.errors || {}), ...localErrors };

    return (
        <Card title="Change password">
            <form className="stack" onSubmit={submit} noValidate style={{ maxWidth: 420 }}>
                {change.isSuccess && (
                    <Alert tone="success">Password changed. You've been signed out on your other devices.</Alert>
                )}
                {change.isError && !Object.keys(change.error.errors || {}).length && (
                    <Alert tone="danger">{change.error.message}</Alert>
                )}
                <TextField
                    label="Current password"
                    type="password"
                    autoComplete="current-password"
                    value={form.currentPassword}
                    onChange={set("currentPassword")}
                    error={errors.currentPassword}
                    required
                />
                <TextField
                    label="New password"
                    type="password"
                    autoComplete="new-password"
                    value={form.newPassword}
                    onChange={set("newPassword")}
                    error={errors.newPassword}
                    hint="At least 8 characters, with a letter and a number."
                    required
                />
                <TextField
                    label="Confirm new password"
                    type="password"
                    autoComplete="new-password"
                    value={form.confirm}
                    onChange={set("confirm")}
                    error={errors.confirm}
                    required
                />
                <div>
                    <Button type="submit" loading={change.isPending}>
                        <KeyRound size={16} aria-hidden /> Change password
                    </Button>
                </div>
            </form>
        </Card>
    );
};

const SignOutEverywhereDialog = ({ onClose }) => {
    const { logoutEverywhere } = useAuth();
    const signOut = useMutation({ mutationFn: logoutEverywhere });

    return (
        <Modal
            title="Sign out on all devices?"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                    <Button variant="danger" loading={signOut.isPending} onClick={() => signOut.mutate()}>
                        Sign out everywhere
                    </Button>
                </>
            }
        >
            <p>
                Every phone, tablet and browser signed in to your account, including this one, will be signed
                out. Do this if you lost a device or think someone else has your password; then change your
                password.
            </p>
            {signOut.isError && <Alert tone="danger">{signOut.error.message}</Alert>}
        </Modal>
    );
};

const Sessions = () => {
    const queryClient = useQueryClient();
    const [confirmAll, setConfirmAll] = useState(false);
    const sessions = useQuery({ queryKey: SESSIONS_KEY, queryFn: () => api("/auth/sessions") });

    const revoke = useMutation({
        mutationFn: (id) => api(`/auth/sessions/${id}`, { method: "DELETE" }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: SESSIONS_KEY }),
    });

    return (
        <Card
            title="Where you're signed in"
            actions={
                <Button variant="secondary" onClick={() => setConfirmAll(true)}>
                    <LogOut size={16} aria-hidden /> Sign out everywhere
                </Button>
            }
        >
            <QueryState
                query={sessions}
                empty={<EmptyState icon={MonitorSmartphone} title="No active sessions" />}
            >
                {(items) => (
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                        {items.map((session) => (
                            <li key={session.id} className="list-item" style={{ flexWrap: "wrap" }}>
                                <div className="stack-sm" style={{ gap: 2, flex: 1, minWidth: 200 }}>
                                    <span className="row" style={{ gap: 8 }}>
                                        <strong>{session.device}</strong>
                                        {session.current && <Badge tone="brand">This device</Badge>}
                                    </span>
                                    <span className="subtle">
                                        Active {formatRelative(session.lastUsedAt)} · Signed in {formatDateTime(session.createdAt)}
                                    </span>
                                </div>
                                {!session.current && (
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        loading={revoke.isPending && revoke.variables === session.id}
                                        onClick={() => revoke.mutate(session.id)}
                                    >
                                        Sign out
                                    </Button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </QueryState>
            {revoke.isError && <Alert tone="danger">{revoke.error.message}</Alert>}
            {confirmAll && <SignOutEverywhereDialog onClose={() => setConfirmAll(false)} />}
        </Card>
    );
};

// Shared by every role: /<role>/account.
export const AccountPage = () => {
    const { user, logout } = useAuth();

    return (
        <div className="stack">
            <PageHeader
                title="Account & security"
                description={`Signed in as ${user?.email}. Manage your password and the devices signed in to your account.`}
                actions={
                    <Button variant="secondary" onClick={logout}>
                        <LogOut size={16} aria-hidden /> Sign out
                    </Button>
                }
            />
            <Alert tone="info" icon={ShieldCheck} title="Keeping your account safe">
                Don&apos;t reuse a password from another site. If you see a device you don&apos;t recognise,
                sign it out and change your password. Read how we protect your data in the{" "}
                <Link to="/privacy-notice">privacy notice</Link>.
            </Alert>
            <ChangePassword />
            <Sessions />
        </div>
    );
};
