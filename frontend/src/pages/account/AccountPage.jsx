import { useState } from "react";
import { Link } from "react-router-dom";
import { KeyRound, LogOut, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";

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
import { ThemePicker } from "../../components/ThemeToggle";

const SESSIONS_KEY = ["auth", "sessions"];

const ChangePassword = () => {
    const { t } = useTranslation("account");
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
            setLocalErrors({ confirm: t("password.mismatch") });
            return;
        }
        setLocalErrors({});
        change.mutate();
    };

    const errors = { ...(change.error?.errors || {}), ...localErrors };

    return (
        <Card title={t("password.title")}>
            <form className="stack" onSubmit={submit} noValidate style={{ maxWidth: 420 }}>
                {change.isSuccess && <Alert tone="success">{t("password.success")}</Alert>}
                {change.isError && !Object.keys(change.error.errors || {}).length && (
                    <Alert tone="danger">{change.error.message}</Alert>
                )}
                <TextField
                    label={t("password.current")}
                    type="password"
                    autoComplete="current-password"
                    value={form.currentPassword}
                    onChange={set("currentPassword")}
                    error={errors.currentPassword}
                    required
                />
                <TextField
                    label={t("password.new")}
                    type="password"
                    autoComplete="new-password"
                    value={form.newPassword}
                    onChange={set("newPassword")}
                    error={errors.newPassword}
                    hint={t("password.hint")}
                    required
                />
                <TextField
                    label={t("password.confirm")}
                    type="password"
                    autoComplete="new-password"
                    value={form.confirm}
                    onChange={set("confirm")}
                    error={errors.confirm}
                    required
                />
                <div>
                    <Button type="submit" loading={change.isPending}>
                        <KeyRound size={16} aria-hidden /> {t("password.submit")}
                    </Button>
                </div>
            </form>
        </Card>
    );
};

const SignOutEverywhereDialog = ({ onClose }) => {
    const { t } = useTranslation("account");
    const { logoutEverywhere } = useAuth();
    const signOut = useMutation({ mutationFn: logoutEverywhere });

    return (
        <Modal
            title={t("signOutEverywhere.title")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                    <Button variant="danger" loading={signOut.isPending} onClick={() => signOut.mutate()}>
                        {t("signOutEverywhere.confirm")}
                    </Button>
                </>
            }
        >
            <p>{t("signOutEverywhere.body")}</p>
            {signOut.isError && <Alert tone="danger">{signOut.error.message}</Alert>}
        </Modal>
    );
};

const Sessions = () => {
    const { t } = useTranslation("account");
    const queryClient = useQueryClient();
    const [confirmAll, setConfirmAll] = useState(false);
    const sessions = useQuery({ queryKey: SESSIONS_KEY, queryFn: () => api("/auth/sessions") });

    const revoke = useMutation({
        mutationFn: (id) => api(`/auth/sessions/${id}`, { method: "DELETE" }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: SESSIONS_KEY }),
    });

    return (
        <Card
            title={t("sessions.title")}
            actions={
                <Button variant="secondary" onClick={() => setConfirmAll(true)}>
                    <LogOut size={16} aria-hidden /> {t("signOutEverywhere.confirm")}
                </Button>
            }
        >
            <QueryState
                query={sessions}
                empty={<EmptyState icon={MonitorSmartphone} title={t("sessions.empty")} />}
            >
                {(items) => (
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                        {items.map((session) => (
                            <li key={session.id} className="list-item" style={{ flexWrap: "wrap" }}>
                                <div className="stack-sm" style={{ gap: 2, flex: 1, minWidth: 200 }}>
                                    <span className="row" style={{ gap: 8 }}>
                                        <strong>{session.device}</strong>
                                        {session.current && <Badge tone="brand">{t("sessions.thisDevice")}</Badge>}
                                    </span>
                                    <span className="subtle">
                                        {t("sessions.activity", {
                                            lastUsed: formatRelative(session.lastUsedAt),
                                            signedIn: formatDateTime(session.createdAt),
                                        })}
                                    </span>
                                </div>
                                {!session.current && (
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        loading={revoke.isPending && revoke.variables === session.id}
                                        onClick={() => revoke.mutate(session.id)}
                                    >
                                        {t("sessions.signOutDevice")}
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
    const { t } = useTranslation("account");
    const { user, logout } = useAuth();

    return (
        <div className="stack">
            <PageHeader
                title={t("title")}
                description={t("description", { email: user?.email })}
                actions={
                    <Button variant="secondary" onClick={logout}>
                        <LogOut size={16} aria-hidden /> {t("common:actions.signOut")}
                    </Button>
                }
            />
            <Alert tone="info" icon={ShieldCheck} title={t("safety.title")}>
                <Trans t={t} i18nKey="safety.body" components={{ noticeLink: <Link to="/privacy-notice" /> }} />
            </Alert>
            <Card title={t("common:theme.label")}>
                <div className="stack-sm">
                    <p className="muted">{t("common:theme.help")}</p>
                    <div>
                        <ThemePicker />
                    </div>
                </div>
            </Card>
            <ChangePassword />
            <Sessions />
        </div>
    );
};
