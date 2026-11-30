import { useState } from "react";
import { Eye, ShieldCheck, ShieldOff, UserPlus } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDate, formatDateTime, formatRelative, humanize } from "../../lib/format";
import { consentScopeLabel, roleLabel } from "../../lib/labels";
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

// Sharing scopes; label and help under `patient:privacy.scopes.<value>`.
const SCOPES = ["PROFILE", "REPORTS", "PRESCRIPTIONS", "APPOINTMENTS", "VITALS"];

// Days; labels under `patient:privacy.durations.<value>`.
const DURATIONS = [7, 30, 90, 365];

// Labels under `patient:privacy.tabs.<value>`.
const GRANT_TABS = ["ACTIVE", "EXPIRED", "REVOKED"];

// Access-log actions with their own sentence under `patient:privacy.log.action`.
const LOG_ACTIONS = [
    "VIEW_RECORD",
    "DOWNLOAD_REPORT",
    "VIEW",
    "EXPORT_FHIR",
    "VIEW_ADHERENCE",
    "VIEW_SUMMARY",
    "CAREGIVER_VIEW_SUMMARY",
    "CAREGIVER_VIEW_VITALS",
    "CAREGIVER_VIEW_ALERTS",
    "CAREGIVER_VIEW_MEDICATIONS",
    "CAREGIVER_VIEW_APPOINTMENTS",
    "CAREGIVER_VIEW_EMERGENCIES",
];

const ScopeBadges = ({ scopes }) => {
    const { t } = useTranslation("patient");

    return (
        <div className="row" style={{ gap: 6 }}>
            {(scopes || []).map((scope) => (
                <Badge key={scope} tone="brand">
                    {SCOPES.includes(scope) ? t(`privacy.scopes.${scope}.label`) : consentScopeLabel(scope)}
                </Badge>
            ))}
        </div>
    );
};

const RevokeDialog = ({ grant, onClose }) => {
    const { t } = useTranslation("patient");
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
            title={t("privacy.revoke.title")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("privacy.revoke.keep")}</Button>
                    <Button variant="danger" loading={revoke.isPending} onClick={() => revoke.mutate()}>
                        {t("privacy.revoke.confirm")}
                    </Button>
                </>
            }
        >
            <p>{t("privacy.revoke.body", { doctor: doctorName(grant.doctorId) })}</p>
            {revoke.isError && <Alert tone="danger" title={t("privacy.revoke.failed")}>{revoke.error.message}</Alert>}
        </Modal>
    );
};

const DoctorPicker = ({ selected, onSelect, error }) => {
    const { t } = useTranslation("patient");
    const [q, setQ] = useState("");
    const doctors = useDoctorSearch({ q, limit: 6 });

    if (selected) {
        return (
            <div className="card card-tight row-between">
                <div className="stack-sm" style={{ gap: 2 }}>
                    <strong>{selected.name}</strong>
                    <span className="subtle">{selected.specialization} · {selected.hospital?.hospitalName}</span>
                </div>
                <Button variant="ghost" size="sm" onClick={() => onSelect(null)}>{t("privacy.picker.change")}</Button>
            </div>
        );
    }

    return (
        <div className="stack-sm">
            <TextField
                label={t("privacy.picker.find")}
                type="search"
                placeholder={t("privacy.picker.placeholder")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                error={error}
            />
            <QueryState
                query={doctors}
                isEmpty={(data) => !data?.items?.length}
                empty={<p className="subtle">{t("privacy.picker.none")}</p>}
            >
                {(data) => (
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label={t("privacy.picker.listLabel")}>
                        {data.items.map((doctor) => (
                            <li key={doctor._id} className="list-item" style={{ alignItems: "center" }}>
                                <div className="stack-sm" style={{ gap: 2 }}>
                                    <strong>{doctor.name}</strong>
                                    <span className="subtle">{doctor.specialization} · {doctor.hospital?.hospitalName}</span>
                                </div>
                                <Button size="sm" variant="secondary" onClick={() => onSelect(doctor)}>
                                    {t("privacy.picker.select")}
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
    const { t } = useTranslation("patient");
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
        if (!doctor) found.doctorId = t("privacy.share.errors.doctor");
        if (scopes.length === 0) found.scopes = t("privacy.share.errors.scopes");
        setErrors(found);
        if (Object.keys(found).length === 0) share.mutate();
    };

    const shown = { ...fieldErrors(share.error), ...errors };

    return (
        <Modal
            title={t("privacy.share.title")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                    <Button type="submit" form="share-form" loading={share.isPending}>
                        {t("privacy.share.submit")}
                    </Button>
                </>
            }
        >
            <form id="share-form" className="stack" onSubmit={submit} noValidate>
                <DoctorPicker selected={doctor} onSelect={setDoctor} error={shown.doctorId} />

                <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                    <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>{t("privacy.share.what")}</legend>
                    {SCOPES.map((scope) => (
                        <label key={scope} className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap", cursor: "pointer" }}>
                            <input
                                type="checkbox"
                                checked={scopes.includes(scope)}
                                onChange={() => toggleScope(scope)}
                                style={{ marginTop: 4, width: 18, height: 18, flexShrink: 0 }}
                            />
                            <span>
                                {t(`privacy.scopes.${scope}.label`)}
                                <span className="subtle" style={{ display: "block" }}>{t(`privacy.scopes.${scope}.help`)}</span>
                            </span>
                        </label>
                    ))}
                    {shown.scopes && <p className="error" role="alert" style={{ color: "var(--danger-600)" }}>{shown.scopes}</p>}
                </fieldset>

                <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                    <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>{t("privacy.share.howLong")}</legend>
                    <div className="row" role="group">
                        {DURATIONS.map((days) => (
                            <button
                                key={days}
                                type="button"
                                className="slot"
                                aria-pressed={durationDays === days}
                                onClick={() => setDurationDays(days)}
                            >
                                {t(`privacy.durations.${days}`)}
                            </button>
                        ))}
                    </div>
                    {shown.durationDays && <p className="error" role="alert" style={{ color: "var(--danger-600)" }}>{shown.durationDays}</p>}
                    <span className="subtle">{t("privacy.share.autoEnd")}</span>
                </fieldset>

                <TextField
                    label={t("privacy.share.purpose")}
                    placeholder={t("privacy.share.purposePlaceholder")}
                    maxLength={300}
                    value={purpose}
                    onChange={(e) => setPurpose(e.target.value)}
                    error={shown.purpose}
                />

                {share.isError && <Alert tone="danger" title={t("privacy.share.failed")}>{share.error.message}</Alert>}
            </form>
        </Modal>
    );
};

const GrantItem = ({ grant, onRevoke }) => {
    const { t } = useTranslation("patient");

    return (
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
                    {grant.effectiveStatus === "ACTIVE" &&
                        t("privacy.grant.until", { date: formatDate(grant.expiresAt), relative: formatRelative(grant.expiresAt) })}
                    {grant.effectiveStatus === "EXPIRED" && t("privacy.grant.ended", { date: formatDate(grant.expiresAt) })}
                    {grant.effectiveStatus === "REVOKED" &&
                        t("privacy.grant.stopped", { date: formatDate(grant.revokedAt || grant.updatedAt) })}
                    {" · "}
                    {grant.createdVia === "APPOINTMENT"
                        ? t("privacy.grant.viaAppointment")
                        : t("privacy.grant.sharedOn", { date: formatDate(grant.createdAt) })}
                </span>
                {grant.purpose && <span className="subtle">{t("privacy.grant.purpose", { purpose: grant.purpose })}</span>}
            </div>
            <div className="stack-sm" style={{ alignItems: "flex-end" }}>
                <StatusBadge status={grant.effectiveStatus} />
                {grant.effectiveStatus === "ACTIVE" && (
                    <Button variant="secondary" size="sm" onClick={() => onRevoke(grant)}>
                        <ShieldOff size={16} aria-hidden /> {t("privacy.grant.stop")}
                    </Button>
                )}
            </div>
        </li>
    );
};

const Grants = () => {
    const { t } = useTranslation("patient");
    const [tab, setTab] = useState("ACTIVE");
    const [revoking, setRevoking] = useState(null);
    const [sharing, setSharing] = useState(false);
    const grants = useQuery({ queryKey: keys.consents, queryFn: () => api("/consents") });

    const inTab = (items) => items.filter((grant) => grant.effectiveStatus === tab);

    return (
        <Card
            title={t("privacy.grants.title")}
            actions={
                <Button onClick={() => setSharing(true)}>
                    <UserPlus size={16} aria-hidden /> {t("privacy.grants.shareWithDoctor")}
                </Button>
            }
        >
            <div className="stack">
                <Tabs
                    tabs={GRANT_TABS.map((value) => ({ value, label: t(`privacy.tabs.${value}`) }))}
                    value={tab}
                    onChange={setTab}
                    label={t("privacy.tabs.label")}
                />
                <div role="tabpanel">
                    <QueryState
                        query={grants}
                        isEmpty={(items) => inTab(items).length === 0}
                        empty={
                            <EmptyState
                                icon={ShieldCheck}
                                title={t(`privacy.grants.empty.${tab}`)}
                                description={tab === "ACTIVE" ? t("privacy.grants.empty.ACTIVEBody") : undefined}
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
    const { t } = useTranslation("patient");
    const log = useQuery({ queryKey: keys.accessLog, queryFn: () => api("/consents/access-log") });

    return (
        <Card title={t("privacy.log.title")}>
            <p className="muted" style={{ marginBottom: "var(--space-3)" }}>
                {t("privacy.log.intro")}
            </p>
            <QueryState
                query={log}
                empty={<EmptyState icon={Eye} title={t("privacy.log.empty")} />}
            >
                {(entries) => (
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                        {entries.map((entry) => (
                            <li key={entry._id} className="list-item" style={{ flexWrap: "wrap" }}>
                                <div className="stack-sm" style={{ gap: 2, flex: 1, minWidth: 200 }}>
                                    <span>
                                        <Trans
                                            t={t}
                                            i18nKey={`privacy.log.action.${LOG_ACTIONS.includes(entry.action) ? entry.action : "other"}`}
                                            values={{
                                                name: entry.doctorId
                                                    ? doctorName(entry.doctorId)
                                                    : entry.actorUserId?.name || roleLabel(entry.actorRole),
                                                // Unknown server action codes have no translation; show them readably.
                                                action: humanize(entry.action),
                                            }}
                                            components={{ strong: <strong /> }}
                                        />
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

export const PrivacyPage = () => {
    const { t } = useTranslation("patient");

    return (
        <div className="stack">
            <PageHeader title={t("privacy.title")} description={t("privacy.description")} />
            <Alert tone="info" icon={ShieldCheck} title={t("privacy.how.title")}>
                {t("privacy.how.body")}
            </Alert>
            <RequireProfile what="sharing">
                <Grants />
                <AiConsentCard />
                <FhirExportCard />
                <AccessLog />
            </RequireProfile>
            <DataRightsCard />
        </div>
    );
};
