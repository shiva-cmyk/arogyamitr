import { useState } from "react";
import { Eye, ShieldCheck, ShieldOff, UserPlus } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { formatDate, formatDateTime, formatRelative, humanize } from "../../lib/format";
import {
    Alert,
    Badge,
    Button,
    Card,
    EmptyState,
    Modal,
    PageHeader,
    QueryState,
    StatusBadge,
    Tabs,
    TextField,
} from "../../components/ui";
import { RequireProfile } from "./PatientComponents";
import { doctorName, fieldErrors, keys, useDoctorSearch } from "./patientData";
import { AiConsentCard } from "./AiConsentCard";
import { DataRightsCard } from "./DataRightsCard";
import { FhirExportCard } from "./FhirExportCard";

const SCOPES = [
    { value: "PROFILE", label: "Health profile", help: "Age, blood group, allergies, conditions, emergency contact" },
    { value: "REPORTS", label: "Medical reports", help: "Test results and scans you've uploaded" },
    { value: "PRESCRIPTIONS", label: "Prescriptions", help: "Medicines prescribed to you" },
    { value: "APPOINTMENTS", label: "Appointments", help: "Your visit history" },
    { value: "VITALS", label: "Vitals", help: "Readings such as blood pressure and sugar" },
];
const SCOPE_LABEL = Object.fromEntries(SCOPES.map((s) => [s.value, s.label]));

const DURATIONS = [
    { value: 7, label: "1 week" },
    { value: 30, label: "30 days" },
    { value: 90, label: "3 months" },
    { value: 365, label: "1 year" },
];

const GRANT_TABS = [
    { value: "ACTIVE", label: "Active" },
    { value: "EXPIRED", label: "Expired" },
    { value: "REVOKED", label: "Stopped" },
];

const ACTION_TEXT = {
    VIEW_RECORD: "viewed your health record",
    DOWNLOAD_REPORT: "opened one of your reports",
    VIEW: "viewed your records",
    EXPORT_FHIR: "downloaded your records (FHIR export)",
    VIEW_ADHERENCE: "viewed your medicine adherence",
    CAREGIVER_VIEW_SUMMARY: "(caregiver) checked your health summary",
    CAREGIVER_VIEW_VITALS: "(caregiver) viewed your vitals",
    CAREGIVER_VIEW_ALERTS: "(caregiver) viewed your health alerts",
    CAREGIVER_VIEW_MEDICATIONS: "(caregiver) viewed your medicines",
    CAREGIVER_VIEW_APPOINTMENTS: "(caregiver) viewed your appointments",
    CAREGIVER_VIEW_EMERGENCIES: "(caregiver) viewed your SOS history",
};

const ScopeBadges = ({ scopes }) => (
    <div className="row" style={{ gap: 6 }}>
        {(scopes || []).map((scope) => (
            <Badge key={scope} tone="brand">{SCOPE_LABEL[scope] || humanize(scope)}</Badge>
        ))}
    </div>
);

const RevokeDialog = ({ grant, onClose }) => {
    const queryClient = useQueryClient();
    const revoke = useMutation({
        mutationFn: () => api(`/consents/${grant._id}/revoke`, { method: "PUT" }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: keys.consents });
            onClose();
        },
    });

    return (
        <Modal
            title="Stop sharing?"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Keep sharing</Button>
                    <Button variant="danger" loading={revoke.isPending} onClick={() => revoke.mutate()}>
                        Stop sharing now
                    </Button>
                </>
            }
        >
            <p>
                {doctorName(grant.doctorId)} will immediately lose access to your records. Anything
                they have already seen stays in their notes. You can share again anytime.
            </p>
            {revoke.isError && <Alert tone="danger" title="Couldn't stop sharing">{revoke.error.message}</Alert>}
        </Modal>
    );
};

const DoctorPicker = ({ selected, onSelect, error }) => {
    const [q, setQ] = useState("");
    const doctors = useDoctorSearch({ q, limit: 6 });

    if (selected) {
        return (
            <div className="card card-tight row-between">
                <div className="stack-sm" style={{ gap: 2 }}>
                    <strong>{selected.name}</strong>
                    <span className="subtle">{selected.specialization} · {selected.hospital?.hospitalName}</span>
                </div>
                <Button variant="ghost" size="sm" onClick={() => onSelect(null)}>Change</Button>
            </div>
        );
    }

    return (
        <div className="stack-sm">
            <TextField
                label="Find the doctor"
                type="search"
                placeholder="Name, specialty or hospital"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                error={error}
            />
            <QueryState
                query={doctors}
                isEmpty={(data) => !data?.items?.length}
                empty={<p className="subtle">No doctors match.</p>}
            >
                {(data) => (
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label="Matching doctors">
                        {data.items.map((doctor) => (
                            <li key={doctor._id} className="list-item" style={{ alignItems: "center" }}>
                                <div className="stack-sm" style={{ gap: 2 }}>
                                    <strong>{doctor.name}</strong>
                                    <span className="subtle">{doctor.specialization} · {doctor.hospital?.hospitalName}</span>
                                </div>
                                <Button size="sm" variant="secondary" onClick={() => onSelect(doctor)}>
                                    Select
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
            </QueryState>
        </div>
    );
};

const ShareDialog = ({ onClose }) => {
    const queryClient = useQueryClient();
    const [doctor, setDoctor] = useState(null);
    const [scopes, setScopes] = useState(["PROFILE", "REPORTS", "PRESCRIPTIONS"]);
    const [durationDays, setDurationDays] = useState(30);
    const [purpose, setPurpose] = useState("");
    const [errors, setErrors] = useState({});

    const share = useMutation({
        mutationFn: () =>
            api("/consents", {
                method: "POST",
                body: { doctorId: doctor._id, scopes, durationDays, purpose: purpose.trim() || undefined },
            }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: keys.consents });
            onClose();
        },
    });

    const toggleScope = (value) =>
        setScopes((current) =>
            current.includes(value) ? current.filter((s) => s !== value) : [...current, value]
        );

    const submit = (event) => {
        event.preventDefault();
        const found = {};
        if (!doctor) found.doctorId = "Choose a doctor";
        if (scopes.length === 0) found.scopes = "Choose at least one thing to share";
        setErrors(found);
        if (Object.keys(found).length === 0) share.mutate();
    };

    const shown = { ...fieldErrors(share.error), ...errors };

    return (
        <Modal
            title="Share records with a doctor"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                    <Button type="submit" form="share-form" loading={share.isPending}>
                        Share
                    </Button>
                </>
            }
        >
            <form id="share-form" className="stack" onSubmit={submit} noValidate>
                <DoctorPicker selected={doctor} onSelect={setDoctor} error={shown.doctorId} />

                <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                    <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>What can they see?</legend>
                    {SCOPES.map((scope) => (
                        <label key={scope.value} className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap", cursor: "pointer" }}>
                            <input
                                type="checkbox"
                                checked={scopes.includes(scope.value)}
                                onChange={() => toggleScope(scope.value)}
                                style={{ marginTop: 4, width: 18, height: 18, flexShrink: 0 }}
                            />
                            <span>
                                {scope.label}
                                <span className="subtle" style={{ display: "block" }}>{scope.help}</span>
                            </span>
                        </label>
                    ))}
                    {shown.scopes && <p className="error" role="alert" style={{ color: "var(--danger-600)" }}>{shown.scopes}</p>}
                </fieldset>

                <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                    <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>For how long?</legend>
                    <div className="row" role="group">
                        {DURATIONS.map((option) => (
                            <button
                                key={option.value}
                                type="button"
                                className="slot"
                                aria-pressed={durationDays === option.value}
                                onClick={() => setDurationDays(option.value)}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>
                    {shown.durationDays && <p className="error" role="alert" style={{ color: "var(--danger-600)" }}>{shown.durationDays}</p>}
                    <span className="subtle">Access ends automatically. You can stop it earlier at any time.</span>
                </fieldset>

                <TextField
                    label="Purpose (optional)"
                    placeholder="e.g. Second opinion on my knee scan"
                    maxLength={300}
                    value={purpose}
                    onChange={(e) => setPurpose(e.target.value)}
                    error={shown.purpose}
                />

                {share.isError && <Alert tone="danger" title="Couldn't share">{share.error.message}</Alert>}
            </form>
        </Modal>
    );
};

const GrantItem = ({ grant, onRevoke }) => (
    <li className="list-item" style={{ flexWrap: "wrap" }}>
        <div className="stack-sm" style={{ flex: 1, minWidth: 220 }}>
            <div className="stack-sm" style={{ gap: 2 }}>
                <strong>{doctorName(grant.doctorId)}</strong>
                <span className="subtle">
                    {[grant.doctorId?.specialization, grant.doctorId?.hospitalId?.hospitalName].filter(Boolean).join(" · ")}
                </span>
            </div>
            <ScopeBadges scopes={grant.scopes} />
            <span className="muted" style={{ fontSize: "0.9rem" }}>
                {grant.effectiveStatus === "ACTIVE" && <>Until {formatDate(grant.expiresAt)} ({formatRelative(grant.expiresAt)})</>}
                {grant.effectiveStatus === "EXPIRED" && <>Ended {formatDate(grant.expiresAt)}</>}
                {grant.effectiveStatus === "REVOKED" && <>You stopped this on {formatDate(grant.revokedAt || grant.updatedAt)}</>}
                {" · "}
                {grant.createdVia === "APPOINTMENT" ? "Shared when booking an appointment" : `Shared on ${formatDate(grant.createdAt)}`}
            </span>
            {grant.purpose && <span className="subtle">Purpose: {grant.purpose}</span>}
        </div>
        <div className="stack-sm" style={{ alignItems: "flex-end" }}>
            <StatusBadge status={grant.effectiveStatus} />
            {grant.effectiveStatus === "ACTIVE" && (
                <Button variant="secondary" size="sm" onClick={() => onRevoke(grant)}>
                    <ShieldOff size={16} aria-hidden /> Stop sharing
                </Button>
            )}
        </div>
    </li>
);

const Grants = () => {
    const [tab, setTab] = useState("ACTIVE");
    const [revoking, setRevoking] = useState(null);
    const [sharing, setSharing] = useState(false);
    const grants = useQuery({ queryKey: keys.consents, queryFn: () => api("/consents") });

    const inTab = (items) => items.filter((grant) => grant.effectiveStatus === tab);

    return (
        <Card
            title="Who can see your records"
            actions={
                <Button onClick={() => setSharing(true)}>
                    <UserPlus size={16} aria-hidden /> Share with a doctor
                </Button>
            }
        >
            <div className="stack">
                <Tabs tabs={GRANT_TABS} value={tab} onChange={setTab} label="Sharing status" />
                <div role="tabpanel">
                    <QueryState
                        query={grants}
                        isEmpty={(items) => inTab(items).length === 0}
                        empty={
                            <EmptyState
                                icon={ShieldCheck}
                                title={tab === "ACTIVE" ? "You're not sharing with anyone" : `No ${tab === "REVOKED" ? "stopped" : "expired"} shares`}
                                description={tab === "ACTIVE" ? "Your records are private to you." : undefined}
                            />
                        }
                    >
                        {(items) => (
                            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                                {inTab(items).map((grant) => (
                                    <GrantItem key={grant._id} grant={grant} onRevoke={setRevoking} />
                                ))}
                            </ul>
                        )}
                    </QueryState>
                </div>
            </div>
            {revoking && <RevokeDialog grant={revoking} onClose={() => setRevoking(null)} />}
            {sharing && <ShareDialog onClose={() => setSharing(false)} />}
        </Card>
    );
};

const AccessLog = () => {
    const log = useQuery({ queryKey: keys.accessLog, queryFn: () => api("/consents/access-log") });

    return (
        <Card title="Access history">
            <p className="muted" style={{ marginBottom: "var(--space-3)" }}>
                Every time a doctor opens your records, it's recorded here.
            </p>
            <QueryState
                query={log}
                empty={<EmptyState icon={Eye} title="No one has viewed your records yet" />}
            >
                {(entries) => (
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                        {entries.map((entry) => (
                            <li key={entry._id} className="list-item" style={{ flexWrap: "wrap" }}>
                                <div className="stack-sm" style={{ gap: 2, flex: 1, minWidth: 200 }}>
                                    <span>
                                        <strong>{entry.doctorId ? doctorName(entry.doctorId) : entry.actorUserId?.name || humanize(entry.actorRole)}</strong>{" "}
                                        {ACTION_TEXT[entry.action] || `accessed your records (${humanize(entry.action)})`}
                                    </span>
                                    <ScopeBadges scopes={entry.scopes} />
                                </div>
                                <time className="subtle" dateTime={entry.createdAt}>
                                    {formatDateTime(entry.createdAt)}
                                </time>
                            </li>
                        ))}
                    </ul>
                )}
            </QueryState>
        </Card>
    );
};

export const PrivacyPage = () => (
    <div className="stack">
        <PageHeader
            title="Privacy & sharing"
            description="Your health records belong to you. Doctors can only see them when you say so."
        />
        <Alert tone="info" icon={ShieldCheck} title="How sharing works">
            You choose which doctor, what they can see, and for how long. Access ends on its own
            when the time is up, and you can stop it earlier with one tap. Every view is logged
            below so you always know who looked at what.
        </Alert>
        <RequireProfile what="sharing controls">
            <Grants />
            <AiConsentCard />
            <FhirExportCard />
            <AccessLog />
        </RequireProfile>
        <DataRightsCard />
    </div>
);
