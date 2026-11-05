import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
    AlertTriangle,
    HeartHandshake,
    Mail,
    Phone,
    Siren,
    UserPlus,
    UserRoundCheck,
    UsersRound,
} from "lucide-react";

import { api } from "../../lib/api";
import { useActingFor } from "../../lib/actingFor";
import { formatDate, formatRelative, humanize } from "../../lib/format";
import {
    Alert,
    Badge,
    Button,
    Card,
    EmptyState,
    Modal,
    PageHeader,
    QueryState,
    Select,
    StatusBadge,
    TextField,
} from "../../components/ui";
import { fieldErrors } from "./patientData";
import {
    CAREGIVER_SCOPES,
    SCOPE_LABEL,
    useCaregivers,
    useDependants,
    useInvitations,
    usePeople,
    useSwitchActingFor,
    vitalText,
} from "./careData";
import "./care.css";

const DURATIONS = [
    { value: "", label: "Until I stop it" },
    { value: "30", label: "30 days" },
    { value: "90", label: "3 months" },
    { value: "365", label: "1 year" },
];

const RELATIONSHIPS = ["Mother", "Father", "Son", "Daughter", "Spouse", "Sibling", "Grandparent", "Friend", "Other"];

const ScopeBadges = ({ scopes }) => (
    <div className="row" style={{ gap: 6 }}>
        {scopes.map((scope) => (
            <Badge key={scope} tone="brand">{SCOPE_LABEL[scope] || humanize(scope)}</Badge>
        ))}
    </div>
);

const useFamilyMutation = (mutationFn, onSuccess) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn,
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: ["family"] });
            onSuccess?.(data);
        },
    });
};

// ---------- Invitations to me ----------

const Invitations = () => {
    const invitations = useInvitations();
    const respond = useFamilyMutation(({ id, action }) =>
        api(`/caregivers/invitations/${id}/${action}`, { method: "PUT" })
    );

    if (!invitations.data?.length) return null;

    return (
        <Card title="Invitations for you">
            {respond.isError && <Alert tone="danger">{respond.error.message}</Alert>}
            <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {invitations.data.map((invite) => (
                    <li key={invite._id} className="list-item" style={{ flexWrap: "wrap", gap: "var(--space-3)" }}>
                        <div className="stack-sm" style={{ flex: 1, minWidth: 220 }}>
                            <strong>
                                {invite.from.name} asked you to be their caregiver
                                {invite.relationship ? ` (${invite.relationship})` : ""}
                            </strong>
                            <span className="muted">You would be able to see:</span>
                            <ScopeBadges scopes={invite.scopes} />
                            <span className="subtle">
                                {invite.durationDays ? `For ${invite.durationDays} days` : "Until either of you stops it"} · sent{" "}
                                {formatRelative(invite.createdAt)}
                            </span>
                        </div>
                        <div className="row" style={{ gap: "var(--space-2)" }}>
                            <Button
                                loading={respond.isPending && respond.variables?.id === invite._id && respond.variables?.action === "accept"}
                                onClick={() => respond.mutate({ id: invite._id, action: "accept" })}
                            >
                                Accept
                            </Button>
                            <Button
                                variant="secondary"
                                onClick={() => respond.mutate({ id: invite._id, action: "decline" })}
                                disabled={respond.isPending}
                            >
                                Decline
                            </Button>
                        </div>
                    </li>
                ))}
            </ul>
        </Card>
    );
};

// ---------- People I care for ----------

const VITAL_LABEL = {
    HEART_RATE: "Heart rate",
    BLOOD_PRESSURE: "Blood pressure",
    SPO2: "SpO₂",
    BLOOD_GLUCOSE: "Sugar",
    TEMPERATURE: "Temperature",
    STEPS: "Steps",
};

const PersonCard = ({ person }) => {
    const emergency = person.activeEmergency;
    const doses = person.todayDoses;

    return (
        <article className="card person-card" aria-label={person.name}>
            <div className="row-between">
                <div className="stack-sm" style={{ gap: 2 }}>
                    <h3>{person.name}</h3>
                    {person.relationship && <span className="subtle">You are their {person.relationship.toLowerCase()}</span>}
                </div>
                {person.phone && (
                    <a className="btn btn-secondary btn-sm" href={`tel:${person.phone}`} aria-label={`Call ${person.name}`}>
                        <Phone size={16} aria-hidden /> Call
                    </a>
                )}
            </div>

            {emergency && (
                <div className="alert alert-danger" role="alert">
                    <Siren size={20} aria-hidden />
                    <div className="stack-sm">
                        <strong>Active SOS · {humanize(emergency.status)}</strong>
                        <span>
                            {emergency.hospitalId?.hospitalName ? `${emergency.hospitalId.hospitalName} is handling it.` : "Finding a hospital."}{" "}
                            Raised {formatRelative(emergency.createdAt)}.
                        </span>
                    </div>
                </div>
            )}

            <dl className="fact-list">
                {person.openAlerts && (
                    <div>
                        <dt>Health alerts</dt>
                        <dd>
                            {person.openAlerts.length ? (
                                <Badge tone="danger">{person.openAlerts.length} open</Badge>
                            ) : (
                                <Badge tone="success">None</Badge>
                            )}
                        </dd>
                    </div>
                )}
                {doses && (
                    <div>
                        <dt>Medicines today</dt>
                        <dd>
                            {doses.total ? `${doses.taken} of ${doses.total} taken` : "None scheduled"}
                            {doses.missed > 0 && <> · <span style={{ color: "var(--danger-700)" }}>{doses.missed} missed</span></>}
                        </dd>
                    </div>
                )}
                {(person.latestVitals || []).slice(0, 3).map((vital) => (
                    <div key={vital.type}>
                        <dt>{VITAL_LABEL[vital.type] || humanize(vital.type)}</dt>
                        <dd>
                            {vitalText(vital)} <span className="subtle">{formatRelative(vital.measuredAt)}</span>
                        </dd>
                    </div>
                ))}
            </dl>

            <Link className="btn btn-primary" to={`/patient/family/people/${person.patientId}`}>
                See details
            </Link>
        </article>
    );
};

const PeopleICareFor = () => {
    const people = usePeople();

    return (
        <Card title="People you care for">
            <QueryState
                query={people}
                empty={
                    <EmptyState
                        icon={HeartHandshake}
                        title="No one yet"
                        description="When a family member invites you as their caregiver and you accept, they appear here."
                    />
                }
            >
                {(items) => (
                    <div className="person-grid">
                        {items.map((person) => (
                            <PersonCard key={person.linkId} person={person} />
                        ))}
                    </div>
                )}
            </QueryState>
        </Card>
    );
};

// ---------- Dependants ----------

const AddDependantModal = ({ onClose }) => {
    const [form, setForm] = useState({ name: "", relationship: "Mother", dateOfBirth: "", gender: "", bloodGroup: "", allergies: "" });
    const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

    const create = useFamilyMutation(
        () =>
            api("/caregivers/dependants", {
                method: "POST",
                body: {
                    name: form.name,
                    relationship: form.relationship,
                    ...(form.dateOfBirth && { dateOfBirth: form.dateOfBirth }),
                    ...(form.gender && { gender: form.gender }),
                    ...(form.bloodGroup && { bloodGroup: form.bloodGroup }),
                    allergies: form.allergies.split(",").map((a) => a.trim()).filter(Boolean),
                },
            }),
        onClose
    );
    const errors = fieldErrors(create.error);

    return (
        <Modal
            title="Add a family member"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                    <Button loading={create.isPending} onClick={() => create.mutate()}>Add</Button>
                </>
            }
        >
            <p className="muted">
                For someone without their own phone, like an elderly parent or a child. You manage their health
                record and can book, upload reports, log vitals and medicines, or raise an SOS for them.
            </p>
            {create.isError && !Object.keys(errors).length && <Alert tone="danger">{create.error.message}</Alert>}
            <TextField label="Full name" value={form.name} onChange={set("name")} error={errors.name} required />
            <Select label="They are your" value={form.relationship} onChange={set("relationship")} options={RELATIONSHIPS.map((r) => ({ value: r, label: r }))} error={errors.relationship} />
            <TextField label="Date of birth" type="date" value={form.dateOfBirth} onChange={set("dateOfBirth")} error={errors.dateOfBirth} />
            <Select label="Gender" placeholder="Not specified" value={form.gender} onChange={set("gender")} options={["FEMALE", "MALE", "OTHER"]} error={errors.gender} />
            <Select label="Blood group" placeholder="Not known" value={form.bloodGroup} onChange={set("bloodGroup")} options={["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((b) => ({ value: b, label: b }))} error={errors.bloodGroup} />
            <TextField label="Allergies" hint="Separate with commas" value={form.allergies} onChange={set("allergies")} error={errors.allergies} />
        </Modal>
    );
};

const Dependants = () => {
    const dependants = useDependants();
    const actingFor = useActingFor();
    const switchTo = useSwitchActingFor();
    const navigate = useNavigate();
    const [adding, setAdding] = useState(false);

    return (
        <Card
            title="Family members you manage"
            actions={
                <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
                    <UserPlus size={16} aria-hidden /> Add
                </Button>
            }
        >
            <QueryState
                query={dependants}
                empty={
                    <EmptyState
                        icon={UsersRound}
                        title="No family members added"
                        description="Add a parent or child who doesn't use the app, and manage their care from your account."
                    />
                }
            >
                {(items) => (
                    <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                        {items.map((dependant) => {
                            const active = actingFor?.patientId === dependant._id;
                            return (
                                <li key={dependant._id} className="list-item" style={{ flexWrap: "wrap", gap: "var(--space-3)" }}>
                                    <div className="stack-sm" style={{ gap: 2, flex: 1, minWidth: 180 }}>
                                        <strong>{dependant.name}</strong>
                                        <span className="subtle">
                                            {[dependant.relationship, dependant.bloodGroup, dependant.dateOfBirth && `Born ${formatDate(dependant.dateOfBirth)}`]
                                                .filter(Boolean)
                                                .join(" · ")}
                                        </span>
                                    </div>
                                    {active ? (
                                        <Button variant="secondary" onClick={() => switchTo(null)}>
                                            Stop acting for them
                                        </Button>
                                    ) : (
                                        <Button
                                            onClick={() => {
                                                switchTo(dependant);
                                                navigate("/patient");
                                            }}
                                        >
                                            <UserRoundCheck size={18} aria-hidden /> Act for {dependant.name.split(" ")[0]}
                                        </Button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </QueryState>
            {adding && <AddDependantModal onClose={() => setAdding(false)} />}
        </Card>
    );
};

// ---------- My caregivers ----------

const InviteModal = ({ onClose }) => {
    const [form, setForm] = useState({
        email: "",
        relationship: "Daughter",
        scopes: ["VIEW_ALERTS", "RECEIVE_SOS"],
        duration: "",
    });
    const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));
    const toggleScope = (scope) =>
        setForm((f) => ({
            ...f,
            scopes: f.scopes.includes(scope) ? f.scopes.filter((s) => s !== scope) : [...f.scopes, scope],
        }));

    const send = useFamilyMutation(
        () =>
            api("/caregivers/invitations", {
                method: "POST",
                body: {
                    email: form.email,
                    relationship: form.relationship,
                    scopes: form.scopes,
                    durationDays: form.duration ? Number(form.duration) : null,
                },
            }),
        onClose
    );
    const errors = fieldErrors(send.error);

    return (
        <Modal
            title="Invite a caregiver"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                    <Button loading={send.isPending} disabled={!form.scopes.length} onClick={() => send.mutate()}>
                        <Mail size={16} aria-hidden /> Send invitation
                    </Button>
                </>
            }
        >
            <p className="muted">
                They sign in to Arogya Mitra with this email (or sign up as a patient) and accept. You can stop sharing at any time,
                and every time they look is shown in your access log.
            </p>
            {send.isError && !Object.keys(errors).length && <Alert tone="danger">{send.error.message}</Alert>}
            <TextField label="Their email" type="email" autoComplete="off" value={form.email} onChange={set("email")} error={errors.email} required />
            <Select label="They are your" value={form.relationship} onChange={set("relationship")} options={RELATIONSHIPS.map((r) => ({ value: r, label: r }))} />
            <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>What they can see</legend>
                <div className="scope-options">
                    {CAREGIVER_SCOPES.map((scope) => (
                        <label key={scope.value} className="scope-option">
                            <input type="checkbox" checked={form.scopes.includes(scope.value)} onChange={() => toggleScope(scope.value)} />
                            <span className="stack-sm" style={{ gap: 2 }}>
                                <strong>{scope.label}</strong>
                                <span className="subtle">{scope.help}</span>
                            </span>
                        </label>
                    ))}
                </div>
                {errors.scopes && <span className="error" role="alert">{errors.scopes}</span>}
            </fieldset>
            <Select label="For how long" value={form.duration} onChange={set("duration")} options={DURATIONS} error={errors.durationDays} />
        </Modal>
    );
};

const MyCaregivers = () => {
    const caregivers = useCaregivers();
    const [inviting, setInviting] = useState(false);
    const [ending, setEnding] = useState(null);
    const revoke = useFamilyMutation(
        (id) => api(`/caregivers/links/${id}/revoke`, { method: "PUT" }),
        () => setEnding(null)
    );

    const current = (caregivers.data || []).filter((link) => ["PENDING", "ACTIVE"].includes(link.effectiveStatus));
    const past = (caregivers.data || []).filter((link) => !["PENDING", "ACTIVE"].includes(link.effectiveStatus));

    return (
        <Card
            title="Your caregivers"
            actions={
                <Button size="sm" onClick={() => setInviting(true)}>
                    <UserPlus size={16} aria-hidden /> Invite
                </Button>
            }
        >
            <QueryState
                query={caregivers}
                isEmpty={(data) => !data || data.length === 0}
                empty={
                    <EmptyState
                        icon={HeartHandshake}
                        title="No caregivers yet"
                        description="Invite a family member to get your SOS alerts, check your vitals or help with medicines."
                    />
                }
            >
                {() => (
                    <div className="stack">
                        <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                            {current.map((link) => (
                                <li key={link._id} className="list-item" style={{ flexWrap: "wrap", gap: "var(--space-3)" }}>
                                    <div className="stack-sm" style={{ gap: 4, flex: 1, minWidth: 220 }}>
                                        <div className="row" style={{ gap: "var(--space-2)" }}>
                                            <strong>{link.caregiverUserId?.name || link.inviteeEmail}</strong>
                                            {link.relationship && <span className="muted">{link.relationship}</span>}
                                            <StatusBadge status={link.effectiveStatus} />
                                        </div>
                                        <ScopeBadges scopes={link.scopes} />
                                        <span className="subtle">
                                            {link.effectiveStatus === "PENDING"
                                                ? `Invitation sent to ${link.inviteeEmail}`
                                                : link.expiresAt
                                                    ? `Until ${formatDate(link.expiresAt)}`
                                                    : "Until you stop it"}
                                        </span>
                                    </div>
                                    <Button variant="secondary" size="sm" onClick={() => setEnding(link)}>
                                        {link.effectiveStatus === "PENDING" ? "Cancel invitation" : "Stop sharing"}
                                    </Button>
                                </li>
                            ))}
                        </ul>
                        {past.length > 0 && (
                            <details>
                                <summary>Past ({past.length})</summary>
                                <ul className="stack-sm" style={{ listStyle: "none", margin: "var(--space-3) 0 0", padding: 0 }}>
                                    {past.map((link) => (
                                        <li key={link._id} className="list-item">
                                            <span>{link.caregiverUserId?.name || link.inviteeEmail}</span>
                                            <StatusBadge status={link.effectiveStatus} />
                                        </li>
                                    ))}
                                </ul>
                            </details>
                        )}
                    </div>
                )}
            </QueryState>
            {inviting && <InviteModal onClose={() => setInviting(false)} />}
            {ending && (
                <Modal
                    title="Stop sharing?"
                    onClose={() => setEnding(null)}
                    footer={
                        <>
                            <Button variant="secondary" onClick={() => setEnding(null)}>Keep</Button>
                            <Button variant="danger" loading={revoke.isPending} onClick={() => revoke.mutate(ending._id)}>
                                Stop now
                            </Button>
                        </>
                    }
                >
                    {revoke.isError && <Alert tone="danger">{revoke.error.message}</Alert>}
                    <p>
                        {ending.caregiverUserId?.name || ending.inviteeEmail} will immediately stop seeing your information and receiving your alerts.
                    </p>
                </Modal>
            )}
        </Card>
    );
};

export const FamilyPage = () => {
    const actingFor = useActingFor();

    return (
        <div className="stack">
            <PageHeader
                title="Family & caregivers"
                description="Share your health updates with family, look after people who share theirs with you, and manage care for parents or children."
            />
            {actingFor && (
                <Alert tone="info" icon={AlertTriangle} title="This page is always about you">
                    Caregivers and invitations here are your own, even while you act for {actingFor.name}.
                </Alert>
            )}
            <Invitations />
            <PeopleICareFor />
            <div className="grid-2">
                <Dependants />
                <MyCaregivers />
            </div>
        </div>
    );
};
