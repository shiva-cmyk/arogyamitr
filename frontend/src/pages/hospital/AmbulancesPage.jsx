import { useState } from "react";
import { Link } from "react-router-dom";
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
        <Modal title="Add ambulance" onClose={close}>
            <form className="stack" onSubmit={submit} noValidate>
                <TextField
                    label="Vehicle number"
                    placeholder="TS09 AB 1234"
                    value={form.vehicleNumber}
                    onChange={set("vehicleNumber")}
                    error={errors.vehicleNumber}
                    autoFocus
                    required
                />
                <TextField
                    label="Driver name"
                    value={form.driverName}
                    onChange={set("driverName")}
                    error={errors.driverName}
                    required
                />
                <TextField
                    label="Driver phone"
                    type="tel"
                    inputMode="tel"
                    value={form.driverPhone}
                    onChange={set("driverPhone")}
                    error={errors.driverPhone}
                    required
                />
                <p className="subtle">The ambulance starts as Available, parked at your hospital&apos;s location.</p>
                {create.error && Object.keys(errors).length === 0 && (
                    <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                        {create.error.message}
                    </p>
                )}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button variant="secondary" onClick={close} disabled={create.isPending}>
                        Cancel
                    </Button>
                    <Button type="submit" loading={create.isPending} disabled={!ready}>
                        Add ambulance
                    </Button>
                </div>
            </form>
        </Modal>
    );
};

// A login for the ambulance's driver, who then uses the driver app
// (/driver) to see the job, update its status and share GPS.
const DriverLoginDialog = ({ ambulance, onClose }) => {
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
        <Modal title={`Driver login for ${ambulance.vehicleNumber}`} onClose={close}>
            <form className="stack" onSubmit={submit} noValidate>
                <p className="muted">
                    The driver signs in with this email and password and sees only this ambulance&apos;s current job.
                    Share the password with them in person.
                </p>
                <TextField label="Driver name" value={form.name} onChange={set("name")} error={errors.name} autoFocus required />
                <TextField
                    label="Driver phone"
                    type="tel"
                    inputMode="tel"
                    value={form.phone}
                    onChange={set("phone")}
                    error={errors.phone}
                    required
                />
                <TextField
                    label="Login email"
                    type="email"
                    autoComplete="off"
                    value={form.email}
                    onChange={set("email")}
                    error={errors.email}
                    required
                />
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
                {create.error && Object.keys(errors).length === 0 && (
                    <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                        {create.error.message}
                    </p>
                )}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button variant="secondary" onClick={close} disabled={create.isPending}>
                        Cancel
                    </Button>
                    <Button type="submit" loading={create.isPending} disabled={!ready}>
                        Create login
                    </Button>
                </div>
            </form>
        </Modal>
    );
};

const RemoveDriverDialog = ({ ambulance, onClose }) => {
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
            title={`Remove driver login for ${ambulance.vehicleNumber}?`}
            confirmLabel="Remove login"
            pending={remove.isPending}
            error={remove.error}
            onConfirm={() => remove.mutate()}
            onClose={onClose}
        >
            <p>
                <strong>{ambulance.driverUserId?.email}</strong> loses access to the driver app straight away and
                can&apos;t sign in again. You can create a new login afterwards.
            </p>
        </ConfirmDialog>
    );
};

const DriverLoginCell = ({ ambulance, onCreate, onRemove }) => {
    const login = ambulance.driverUserId && typeof ambulance.driverUserId === "object" ? ambulance.driverUserId : null;

    if (!login) {
        return (
            <Button size="sm" variant="secondary" onClick={onCreate}>
                <KeyRound size={16} aria-hidden /> Create login
            </Button>
        );
    }

    return (
        <div className="stack-sm" style={{ alignItems: "flex-start", gap: 4 }}>
            <span className="subtle" style={{ overflowWrap: "anywhere" }}>{login.email}</span>
            <Button size="sm" variant="ghost" onClick={onRemove} aria-label={`Remove driver login for ${ambulance.vehicleNumber}`}>
                <UserX size={16} aria-hidden /> Remove
            </Button>
        </div>
    );
};

export const AmbulancesPage = () => {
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
                title="Ambulances"
                description="Your fleet. Only Available ambulances can be assigned to an emergency."
                actions={
                    <Button onClick={() => setAdding(true)} disabled={ambulances.error?.status === 404}>
                        <Plus size={18} aria-hidden /> Add ambulance
                    </Button>
                }
            />

            {list.length > 0 && (
                <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
                    <Stat label="Available" value={count("AVAILABLE")} />
                    <Stat label="Assigned" value={count("ASSIGNED")} />
                    <Stat label="On trip" value={count("ON_TRIP")} />
                    <Stat label="Offline" value={count("OFFLINE")} />
                </div>
            )}

            <Card>
                {ambulances.error?.status === 404 ? (
                    <EmptyState
                        icon={Ambulance}
                        title="Create your hospital profile first"
                        action={<Link to="/hospital/profile">Go to profile</Link>}
                    />
                ) : ambulances.isError && !ambulances.data ? (
                    <ErrorState error={ambulances.error} onRetry={() => ambulances.refetch()} />
                ) : (
                    <QueryState
                        query={{ ...ambulances, isError: false }}
                        empty={
                            <EmptyState
                                icon={Ambulance}
                                title="No ambulances yet"
                                description="Add your ambulances so you can send them to accepted emergencies."
                                action={<Button onClick={() => setAdding(true)}>Add ambulance</Button>}
                            />
                        }
                    >
                        {(items) => (
                            <div className="table-wrap">
                                <table className="table">
                                    <thead>
                                        <tr>
                                            <th>Vehicle</th>
                                            <th>Driver</th>
                                            <th>Status</th>
                                            <th>Driver app</th>
                                            <th>Last update</th>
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
                                                            <Link to="/hospital" className="subtle">On an emergency</Link>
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
