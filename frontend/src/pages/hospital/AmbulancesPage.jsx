import { useState } from "react";
import { Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { Ambulance, KeyRound, Plus, UserX } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import "./hospital.css";
import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import {
    Button,
    Card,
    EmptyState,
    ErrorState,
    Modal,
    PageHeader,
    QueryState,
    Stat,
    StatusBadge,
    TextField,
} from "../../components/ui";
import { AMBULANCES_KEY, telLink, useAmbulances, useStableCallback } from "./hospitalApi";
import { ConfirmDialog } from "./ConfirmDialog";

const EMPTY = { vehicleNumber: "", driverName: "", driverPhone: "" };

const AddAmbulanceDialog = ({ onClose }) => {
    const { t } = useTranslation("hospital");
    const queryClient = useQueryClient();
    const [form, setForm] = useState(EMPTY);

    const create = useMutation({
        mutationFn: (body) => api("/ambulances", { method: "POST", body }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: AMBULANCES_KEY });
            onClose();
        },
    });

    const close = useStableCallback(() => !create.isPending && onClose());
    const errors = create.error?.errors || {};
    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const submit = (e) => {
        e.preventDefault();
        create.mutate({
            vehicleNumber: form.vehicleNumber.trim(),
            driverName: form.driverName.trim(),
            driverPhone: form.driverPhone.trim(),
        });
    };

    const ready = form.vehicleNumber.trim() && form.driverName.trim() && form.driverPhone.trim();

    return (
        <Modal title={t("ambulances.add")} onClose={close}>
            <form className="stack" onSubmit={submit} noValidate>
                <TextField
                    label={t("ambulances.vehicleNumber")}
                    placeholder={t("ambulances.vehicleNumberPlaceholder")}
                    value={form.vehicleNumber}
                    onChange={set("vehicleNumber")}
                    error={errors.vehicleNumber}
                    autoFocus
                    required
                />
                <TextField
                    label={t("ambulances.driverName")}
                    value={form.driverName}
                    onChange={set("driverName")}
                    error={errors.driverName}
                    required
                />
                <TextField
                    label={t("ambulances.driverPhone")}
                    type="tel"
                    inputMode="tel"
                    value={form.driverPhone}
                    onChange={set("driverPhone")}
                    error={errors.driverPhone}
                    required
                />
                <p className="subtle">{t("ambulances.startsAvailable")}</p>
                {create.error && Object.keys(errors).length === 0 && (
                    <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                        {create.error.message}
                    </p>
                )}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button variant="secondary" onClick={close} disabled={create.isPending}>
                        {t("common:actions.cancel")}
                    </Button>
                    <Button type="submit" loading={create.isPending} disabled={!ready}>
                        {t("ambulances.add")}
                    </Button>
                </div>
            </form>
        </Modal>
    );
};

// A login for the ambulance's driver, who then uses the driver app
// (/driver) to see the job, update its status and share GPS.
const DriverLoginDialog = ({ ambulance, onClose }) => {
    const { t } = useTranslation("hospital");
    const queryClient = useQueryClient();
    const [form, setForm] = useState({
        name: ambulance.driverName || "",
        phone: ambulance.driverPhone || "",
        email: "",
        password: "",
    });

    const create = useMutation({
        mutationFn: (body) => api(`/ambulances/${ambulance._id}/driver`, { method: "POST", body }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: AMBULANCES_KEY });
            onClose();
        },
    });

    const close = useStableCallback(() => !create.isPending && onClose());
    const errors = create.error?.errors || {};
    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
    const ready = Object.values(form).every((value) => value.trim());

    const submit = (e) => {
        e.preventDefault();
        create.mutate({
            name: form.name.trim(),
            phone: form.phone.trim(),
            email: form.email.trim(),
            password: form.password,
        });
    };

    return (
        <Modal title={t("ambulances.driverLogin.title", { vehicle: ambulance.vehicleNumber })} onClose={close}>
            <form className="stack" onSubmit={submit} noValidate>
                <p className="muted">{t("ambulances.driverLogin.intro")}</p>
                <TextField
                    label={t("ambulances.driverName")}
                    value={form.name}
                    onChange={set("name")}
                    error={errors.name}
                    autoFocus
                    required
                />
                <TextField
                    label={t("ambulances.driverPhone")}
                    type="tel"
                    inputMode="tel"
                    value={form.phone}
                    onChange={set("phone")}
                    error={errors.phone}
                    required
                />
                <TextField
                    label={t("ambulances.driverLogin.email")}
                    type="email"
                    autoComplete="off"
                    value={form.email}
                    onChange={set("email")}
                    error={errors.email}
                    required
                />
                <TextField
                    label={t("ambulances.driverLogin.password")}
                    type="password"
                    autoComplete="new-password"
                    value={form.password}
                    onChange={set("password")}
                    error={errors.password}
                    hint={t("ambulances.driverLogin.passwordHint")}
                    required
                />
                {create.error && Object.keys(errors).length === 0 && (
                    <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                        {create.error.message}
                    </p>
                )}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button variant="secondary" onClick={close} disabled={create.isPending}>
                        {t("common:actions.cancel")}
                    </Button>
                    <Button type="submit" loading={create.isPending} disabled={!ready}>
                        {t("ambulances.driverLogin.create")}
                    </Button>
                </div>
            </form>
        </Modal>
    );
};

const RemoveDriverDialog = ({ ambulance, onClose }) => {
    const { t } = useTranslation("hospital");
    const queryClient = useQueryClient();
    const remove = useMutation({
        mutationFn: () => api(`/ambulances/${ambulance._id}/driver`, { method: "DELETE" }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: AMBULANCES_KEY });
            onClose();
        },
    });

    return (
        <ConfirmDialog
            title={t("ambulances.removeDriver.title", { vehicle: ambulance.vehicleNumber })}
            confirmLabel={t("ambulances.removeDriver.confirm")}
            pending={remove.isPending}
            error={remove.error}
            onConfirm={() => remove.mutate()}
            onClose={onClose}
        >
            <p>
                <Trans
                    t={t}
                    i18nKey="ambulances.removeDriver.body"
                    values={{ email: ambulance.driverUserId?.email || "" }}
                    components={{ strong: <strong /> }}
                />
            </p>
        </ConfirmDialog>
    );
};

const DriverLoginCell = ({ ambulance, onCreate, onRemove }) => {
    const { t } = useTranslation("hospital");
    const login = ambulance.driverUserId && typeof ambulance.driverUserId === "object" ? ambulance.driverUserId : null;

    if (!login) {
        return (
            <Button size="sm" variant="secondary" onClick={onCreate}>
                <KeyRound size={16} aria-hidden /> {t("ambulances.driverLogin.create")}
            </Button>
        );
    }

    return (
        <div className="stack-sm" style={{ alignItems: "flex-start", gap: 4 }}>
            <span className="subtle" style={{ overflowWrap: "anywhere" }}>{login.email}</span>
            <Button
                size="sm"
                variant="ghost"
                onClick={onRemove}
                aria-label={t("ambulances.removeDriver.ariaLabel", { vehicle: ambulance.vehicleNumber })}
            >
                <UserX size={16} aria-hidden /> {t("common:actions.remove")}
            </Button>
        </div>
    );
};

export const AmbulancesPage = () => {
    const { t } = useTranslation("hospital");
    const ambulances = useAmbulances();
    const [adding, setAdding] = useState(false);
    const closeAdd = useStableCallback(() => setAdding(false));
    const [driverDialog, setDriverDialog] = useState(null); // { kind, ambulance }
    const closeDriverDialog = useStableCallback(() => setDriverDialog(null));
    const list = ambulances.data || [];
    const count = (status) => list.filter((a) => a.status === status).length;

    return (
        <div className="stack hospital-page">
            <PageHeader
                title={t("ambulances.title")}
                description={t("ambulances.description")}
                actions={
                    <Button onClick={() => setAdding(true)} disabled={ambulances.error?.status === 404}>
                        <Plus size={18} aria-hidden /> {t("ambulances.add")}
                    </Button>
                }
            />

            {list.length > 0 && (
                <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
                    <Stat label={t("ambulances.stats.available")} value={count("AVAILABLE")} />
                    <Stat label={t("ambulances.stats.assigned")} value={count("ASSIGNED")} />
                    <Stat label={t("ambulances.stats.onTrip")} value={count("ON_TRIP")} />
                    <Stat label={t("ambulances.stats.offline")} value={count("OFFLINE")} />
                </div>
            )}

            <Card>
                {ambulances.error?.status === 404 ? (
                    <EmptyState
                        icon={Ambulance}
                        title={t("shared.createProfileFirst")}
                        action={<Link to="/hospital/profile">{t("shared.goToProfile")}</Link>}
                    />
                ) : ambulances.isError && !ambulances.data ? (
                    <ErrorState error={ambulances.error} onRetry={() => ambulances.refetch()} />
                ) : (
                    <QueryState
                        query={{ ...ambulances, isError: false }}
                        empty={
                            <EmptyState
                                icon={Ambulance}
                                title={t("ambulances.emptyTitle")}
                                description={t("ambulances.emptyDescription")}
                                action={<Button onClick={() => setAdding(true)}>{t("ambulances.add")}</Button>}
                            />
                        }
                    >
                        {(items) => (
                            <div className="table-wrap">
                                <table className="table">
                                    <thead>
                                        <tr>
                                            <th>{t("ambulances.table.vehicle")}</th>
                                            <th>{t("ambulances.table.driver")}</th>
                                            <th>{t("ambulances.table.status")}</th>
                                            <th>{t("ambulances.table.driverApp")}</th>
                                            <th>{t("ambulances.table.lastUpdate")}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {items.map((a) => (
                                            <tr key={a._id}>
                                                <td><strong className="mono">{a.vehicleNumber}</strong></td>
                                                <td>
                                                    {a.driverName}
                                                    <br />
                                                    <a href={telLink(a.driverPhone)} className="subtle">{a.driverPhone}</a>
                                                </td>
                                                <td>
                                                    <div className="stack-sm" style={{ alignItems: "flex-start" }}>
                                                        <StatusBadge status={a.status} />
                                                        {a.assignedEmergencyId && (
                                                            <Link to="/hospital" className="subtle">
                                                                {t("ambulances.onEmergency")}
                                                            </Link>
                                                        )}
                                                    </div>
                                                </td>
                                                <td>
                                                    <DriverLoginCell
                                                        ambulance={a}
                                                        onCreate={() => setDriverDialog({ kind: "create", ambulance: a })}
                                                        onRemove={() => setDriverDialog({ kind: "remove", ambulance: a })}
                                                    />
                                                </td>
                                                <td className="subtle">{formatDateTime(a.updatedAt)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </QueryState>
                )}
            </Card>

            {adding && <AddAmbulanceDialog onClose={closeAdd} />}
            {driverDialog?.kind === "create" && (
                <DriverLoginDialog ambulance={driverDialog.ambulance} onClose={closeDriverDialog} />
            )}
            {driverDialog?.kind === "remove" && (
                <RemoveDriverDialog ambulance={driverDialog.ambulance} onClose={closeDriverDialog} />
            )}
        </div>
    );
};
