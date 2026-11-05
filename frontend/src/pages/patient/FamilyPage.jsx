import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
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
import { formatDate, formatRelative } from "../../lib/format";
import { bloodGroupLabel, caregiverScopeLabel, genderLabel, statusLabel } from "../../lib/labels";
import { vitalLabel } from "../../lib/vitals";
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
    RELATIONSHIPS,
    relationshipLabel,
    useCaregivers,
    useDependants,
    useInvitations,
    usePeople,
    useSwitchActingFor,
    vitalText,
} from "./careData";
import "./care.css";

// Sharing durations in days ("" = until stopped); text in care.json
// under `family.duration.*`.
const DURATIONS = ["", "30", "90", "365"];

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

const ScopeBadges = ({ scopes }) => {
    useTranslation();

    return (
        <div className="row" style={{ gap: 6 }}>
            {scopes.map((scope) => (
                <Badge key={scope} tone="brand">{caregiverScopeLabel(scope)}</Badge>
            ))}
        </div>
    );
};

const useRelationshipOptions = () => {
    const { t } = useTranslation("care");
    return RELATIONSHIPS.map((r) => ({ value: r, label: relationshipLabel(t, r) }));
};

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
    const { t } = useTranslation("care");
    const invitations = useInvitations();
    const respond = useFamilyMutation(({ id, action }) =>
        api(`/caregivers/invitations/${id}/${action}`, { method: "PUT" })
    );

    if (!invitations.data?.length) return null;

    return (
        <Card title={t("family.invitations.title")}>
            {respond.isError && <Alert tone="danger">{respond.error.message}</Alert>}
            <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {invitations.data.map((invite) => (
                    <li key={invite._id} className="list-item" style={{ flexWrap: "wrap", gap: "var(--space-3)" }}>
                        <div className="stack-sm" style={{ flex: 1, minWidth: 220 }}>
                            <strong>
                                {invite.relationship
                                    ? t("family.invitations.askedWithRelationship", {
                                          name: invite.from.name,
                                          relationship: relationshipLabel(t, invite.relationship),
                                      })
                                    : t("family.invitations.asked", { name: invite.from.name })}
                            </strong>
                            <span className="muted">{t("family.invitations.wouldSee")}</span>
                            <ScopeBadges scopes={invite.scopes} />
                            <span className="subtle">
                                {invite.durationDays
                                    ? t("family.invitations.forDaysSent", {
                                          count: invite.durationDays,
                                          time: formatRelative(invite.createdAt),
                                      })
                                    : t("family.invitations.untilStoppedSent", { time: formatRelative(invite.createdAt) })}
                            </span>
                        </div>
                        <div className="row" style={{ gap: "var(--space-2)" }}>
                            <Button
                                loading={respond.isPending && respond.variables?.id === invite._id && respond.variables?.action === "accept"}
                                onClick={() => respond.mutate({ id: invite._id, action: "accept" })}
                            >
                                {t("common:actions.accept")}
                            </Button>
                            <Button
                                variant="secondary"
                                onClick={() => respond.mutate({ id: invite._id, action: "decline" })}
                                disabled={respond.isPending}
                            >
                                {t("common:actions.decline")}
                            </Button>
                        </div>
                    </li>
                ))}
            </ul>
        </Card>
    );
};

// ---------- People I care for ----------

const PersonCard = ({ person }) => {
    const { t } = useTranslation("care");
    const emergency = person.activeEmergency;
    const doses = person.todayDoses;

    return (
        <article className="card person-card" aria-label={person.name}>
            <div className="row-between">
                <div className="stack-sm" style={{ gap: 2 }}>
                    <h3>{person.name}</h3>
                    {person.relationship && (
                        <span className="subtle">
                            {t("family.youAreTheir", { relationship: relationshipLabel(t, person.relationship).toLowerCase() })}
                        </span>
                    )}
                </div>
                {person.phone && (
                    <a
                        className="btn btn-secondary btn-sm"
                        href={`tel:${person.phone}`}
                        aria-label={t("family.callPerson", { name: person.name })}
                    >
                        <Phone size={16} aria-hidden /> {t("common:actions.call")}
                    </a>
                )}
            </div>

            {emergency && (
                <div className="alert alert-danger" role="alert">
                    <Siren size={20} aria-hidden />
                    <div className="stack-sm">
                        <strong>{t("family.sos.active", { status: statusLabel(emergency.status) })}</strong>
                        <span>
                            {emergency.hospitalId?.hospitalName
                                ? t("family.sos.handledBy", {
                                      hospital: emergency.hospitalId.hospitalName,
                                      time: formatRelative(emergency.createdAt),
                                  })
                                : t("family.sos.findingHospital", { time: formatRelative(emergency.createdAt) })}
                        </span>
                    </div>
                </div>
            )}

            <dl className="fact-list">
                {person.openAlerts && (
                    <div>
                        <dt>{t("family.person.healthAlerts")}</dt>
                        <dd>
                            {person.openAlerts.length ? (
                                <Badge tone="danger">{t("family.person.openAlerts", { count: person.openAlerts.length })}</Badge>
                            ) : (
                                <Badge tone="success">{t("common:state.none")}</Badge>
                            )}
                        </dd>
                    </div>
                )}
                {doses && (
                    <div>
                        <dt>{t("family.person.medicinesToday")}</dt>
                        <dd>
                            {doses.total
                                ? t("family.person.takenOfTotal", { taken: doses.taken, total: doses.total })
                                : t("family.person.noneScheduled")}
                            {doses.missed > 0 && (
                                <> · <span style={{ color: "var(--danger-700)" }}>{t("medicines.missedCount", { count: doses.missed })}</span></>
                            )}
                        </dd>
                    </div>
                )}
                {(person.latestVitals || []).slice(0, 3).map((vital) => (
                    <div key={vital.type}>
                        <dt>{vitalLabel(vital.type)}</dt>
                        <dd>
                            {vitalText(vital)} <span className="subtle">{formatRelative(vital.measuredAt)}</span>
                        </dd>
                    </div>
                ))}
            </dl>

            <Link className="btn btn-primary" to={`/patient/family/people/${person.patientId}`}>
                {t("family.person.seeDetails")}
            </Link>
        </article>
    );
};

const PeopleICareFor = () => {
    const { t } = useTranslation("care");
    const people = usePeople();

    return (
        <Card title={t("family.people.title")}>
            <QueryState
                query={people}
                empty={
                    <EmptyState
                        icon={HeartHandshake}
                        title={t("family.people.emptyTitle")}
                        description={t("family.people.emptyText")}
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
    const { t } = useTranslation("care");
    const relationshipOptions = useRelationshipOptions();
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
            title={t("family.dependants.addTitle")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                    <Button loading={create.isPending} onClick={() => create.mutate()}>{t("common:actions.add")}</Button>
                </>
            }
        >
            <p className="muted">{t("family.dependants.addIntro")}</p>
            {create.isError && !Object.keys(errors).length && <Alert tone="danger">{create.error.message}</Alert>}
            <TextField label={t("family.dependants.fullName")} value={form.name} onChange={set("name")} error={errors.name} required />
            <Select label={t("family.theyAreYour")} value={form.relationship} onChange={set("relationship")} options={relationshipOptions} error={errors.relationship} />
            <TextField label={t("family.dependants.dateOfBirth")} type="date" value={form.dateOfBirth} onChange={set("dateOfBirth")} error={errors.dateOfBirth} />
            <Select
                label={t("family.dependants.gender")}
                placeholder={t("family.dependants.genderNotSpecified")}
                value={form.gender}
                onChange={set("gender")}
                options={["FEMALE", "MALE", "OTHER"].map((g) => ({ value: g, label: genderLabel(g) }))}
                error={errors.gender}
            />
            <Select
                label={t("family.dependants.bloodGroup")}
                placeholder={t("family.dependants.bloodGroupUnknown")}
                value={form.bloodGroup}
                onChange={set("bloodGroup")}
                options={BLOOD_GROUPS.map((b) => ({ value: b, label: bloodGroupLabel(b) }))}
                error={errors.bloodGroup}
            />
            <TextField label={t("family.dependants.allergies")} hint={t("family.dependants.allergiesHint")} value={form.allergies} onChange={set("allergies")} error={errors.allergies} />
        </Modal>
    );
};

const Dependants = () => {
    const { t } = useTranslation("care");
    const dependants = useDependants();
    const actingFor = useActingFor();
    const switchTo = useSwitchActingFor();
    const navigate = useNavigate();
    const [adding, setAdding] = useState(false);

    return (
        <Card
            title={t("family.dependants.title")}
            actions={
                <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
                    <UserPlus size={16} aria-hidden /> {t("common:actions.add")}
                </Button>
            }
        >
            <QueryState
                query={dependants}
                empty={
                    <EmptyState
                        icon={UsersRound}
                        title={t("family.dependants.emptyTitle")}
                        description={t("family.dependants.emptyText")}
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
                                            {[
                                                relationshipLabel(t, dependant.relationship),
                                                dependant.bloodGroup && bloodGroupLabel(dependant.bloodGroup),
                                                dependant.dateOfBirth &&
                                                    t("family.dependants.born", { date: formatDate(dependant.dateOfBirth) }),
                                            ]
                                                .filter(Boolean)
                                                .join(" · ")}
                                        </span>
                                    </div>
                                    {active ? (
                                        <Button variant="secondary" onClick={() => switchTo(null)}>
                                            {t("family.dependants.stopActing")}
                                        </Button>
                                    ) : (
                                        <Button
                                            onClick={() => {
                                                switchTo(dependant);
                                                navigate("/patient");
                                            }}
                                        >
                                            <UserRoundCheck size={18} aria-hidden />{" "}
                                            {t("family.dependants.actFor", { name: dependant.name.split(" ")[0] })}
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
    const { t } = useTranslation("care");
    const relationshipOptions = useRelationshipOptions();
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
            title={t("family.invite.title")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                    <Button loading={send.isPending} disabled={!form.scopes.length} onClick={() => send.mutate()}>
                        <Mail size={16} aria-hidden /> {t("family.invite.send")}
                    </Button>
                </>
            }
        >
            <p className="muted">{t("family.invite.intro")}</p>
            {send.isError && !Object.keys(errors).length && <Alert tone="danger">{send.error.message}</Alert>}
            <TextField label={t("family.invite.email")} type="email" autoComplete="off" value={form.email} onChange={set("email")} error={errors.email} required />
            <Select label={t("family.theyAreYour")} value={form.relationship} onChange={set("relationship")} options={relationshipOptions} />
            <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>{t("family.invite.whatTheyCanSee")}</legend>
                <div className="scope-options">
                    {CAREGIVER_SCOPES.map((scope) => (
                        <label key={scope} className="scope-option">
                            <input type="checkbox" checked={form.scopes.includes(scope)} onChange={() => toggleScope(scope)} />
                            <span className="stack-sm" style={{ gap: 2 }}>
                                <strong>{t(`scopes.${scope}.label`)}</strong>
                                <span className="subtle">{t(`scopes.${scope}.help`)}</span>
                            </span>
                        </label>
                    ))}
                </div>
                {errors.scopes && <span className="error" role="alert">{errors.scopes}</span>}
            </fieldset>
            <Select
                label={t("family.invite.howLong")}
                value={form.duration}
                onChange={set("duration")}
                options={DURATIONS.map((value) => ({ value, label: t(`family.duration.${value || "untilStopped"}`) }))}
                error={errors.durationDays}
            />
        </Modal>
    );
};

const MyCaregivers = () => {
    const { t } = useTranslation("care");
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
            title={t("family.caregivers.title")}
            actions={
                <Button size="sm" onClick={() => setInviting(true)}>
                    <UserPlus size={16} aria-hidden /> {t("family.caregivers.invite")}
                </Button>
            }
        >
            <QueryState
                query={caregivers}
                isEmpty={(data) => !data || data.length === 0}
                empty={
                    <EmptyState
                        icon={HeartHandshake}
                        title={t("family.caregivers.emptyTitle")}
                        description={t("family.caregivers.emptyText")}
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
                                            {link.relationship && (
                                                <span className="muted">{relationshipLabel(t, link.relationship)}</span>
                                            )}
                                            <StatusBadge status={link.effectiveStatus} />
                                        </div>
                                        <ScopeBadges scopes={link.scopes} />
                                        <span className="subtle">
                                            {link.effectiveStatus === "PENDING"
                                                ? t("family.caregivers.invitationSentTo", { email: link.inviteeEmail })
                                                : link.expiresAt
                                                    ? t("family.caregivers.until", { date: formatDate(link.expiresAt) })
                                                    : t("family.caregivers.untilYouStop")}
                                        </span>
                                    </div>
                                    <Button variant="secondary" size="sm" onClick={() => setEnding(link)}>
                                        {link.effectiveStatus === "PENDING"
                                            ? t("family.caregivers.cancelInvitation")
                                            : t("family.caregivers.stopSharing")}
                                    </Button>
                                </li>
                            ))}
                        </ul>
                        {past.length > 0 && (
                            <details>
                                <summary>{t("family.caregivers.past", { count: past.length })}</summary>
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
                    title={t("family.stop.title")}
                    onClose={() => setEnding(null)}
                    footer={
                        <>
                            <Button variant="secondary" onClick={() => setEnding(null)}>{t("family.stop.keep")}</Button>
                            <Button variant="danger" loading={revoke.isPending} onClick={() => revoke.mutate(ending._id)}>
                                {t("family.stop.confirm")}
                            </Button>
                        </>
                    }
                >
                    {revoke.isError && <Alert tone="danger">{revoke.error.message}</Alert>}
                    <p>{t("family.stop.text", { name: ending.caregiverUserId?.name || ending.inviteeEmail })}</p>
                </Modal>
            )}
        </Card>
    );
};

export const FamilyPage = () => {
    const { t } = useTranslation("care");
    const actingFor = useActingFor();

    return (
        <div className="stack">
            <PageHeader title={t("family.title")} description={t("family.description")} />
            {actingFor && (
                <Alert tone="info" icon={AlertTriangle} title={t("family.actingAlert.title")}>
                    {t("family.actingAlert.text", { name: actingFor.name })}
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
