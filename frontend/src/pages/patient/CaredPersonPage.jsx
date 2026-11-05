import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Lock, Phone, Siren } from "lucide-react";

import { TrendChart } from "../../components/TrendChart";
import { formatDate, formatDateTime, formatRelative, humanize } from "../../lib/format";
import { vitalLabel } from "../../lib/vitals";
import {
    Badge,
    Card,
    EmptyState,
    ErrorState,
    PageHeader,
    QueryState,
    Spinner,
    StatusBadge,
    Tabs,
} from "../../components/ui";
import { DOSE_LABEL, DOSE_TONE, SCOPE_LABEL, usePerson, usePersonSection, vitalText } from "./careData";
import { AdherenceView } from "./MedicinesPage";
import "./care.css";

const SECTIONS = [
    { value: "overview", label: "Overview" },
    { value: "vitals", label: "Vitals", scope: "VIEW_VITALS" },
    { value: "alerts", label: "Alerts", scope: "VIEW_ALERTS" },
    { value: "medications", label: "Medicines", scope: "VIEW_MEDICATIONS" },
    { value: "appointments", label: "Appointments", scope: "VIEW_APPOINTMENTS" },
    { value: "emergencies", label: "SOS", scope: "RECEIVE_SOS" },
];

const list = { listStyle: "none", margin: 0, padding: 0 };

const toPoints = (summary) =>
    summary.days.map((day) => ({
        date: day.date,
        values: summary.type === "BLOOD_PRESSURE" ? [day.systolicAvg, day.diastolicAvg] : [day.total ?? day.avg],
    }));

const Vitals = ({ patientId }) => {
    const vitals = usePersonSection(patientId, "vitals", { query: "?days=30" });

    return (
        <QueryState query={vitals} empty={<EmptyState title="No readings in the last 30 days" />}>
            {(summaries) => (
                <div className="stack">
                    {summaries.map((s) => (
                        <Card key={s.type} title={vitalLabel(s.type)} tight>
                            <TrendChart
                                title={`${vitalLabel(s.type)} (daily ${["STEPS", "SLEEP"].includes(s.type) ? "total" : "average"})`}
                                unit={s.unit}
                                points={toPoints(s)}
                                series={s.type === "BLOOD_PRESSURE" ? [{ label: "Systolic" }, { label: "Diastolic" }] : undefined}
                            />
                            {s.latest && (
                                <span className="subtle">
                                    Latest {vitalText({ type: s.type, unit: s.unit, ...s.latest })}, {formatDateTime(s.latest.measuredAt)}
                                </span>
                            )}
                        </Card>
                    ))}
                    <p className="disclaimer">Readings from consumer wearables are not medical-grade.</p>
                </div>
            )}
        </QueryState>
    );
};

const Alerts = ({ patientId }) => {
    const alerts = usePersonSection(patientId, "alerts");

    return (
        <QueryState query={alerts} empty={<EmptyState title="No health alerts" />}>
            {(items) => (
                <ul className="stack-sm" style={list}>
                    {items.map((alert) => (
                        <li key={alert._id} className="list-item" style={{ flexWrap: "wrap" }}>
                            <div className="stack-sm" style={{ gap: 2 }}>
                                <strong>{alert.message}</strong>
                                <span className="subtle">{formatDateTime(alert.measuredAt || alert.createdAt)}</span>
                            </div>
                            <div className="row" style={{ gap: 6 }}>
                                <StatusBadge status={alert.severity} />
                                <Badge tone={alert.status === "OPEN" ? "warning" : "success"}>
                                    {alert.status === "OPEN" ? "Open" : "Reviewed by doctor"}
                                </Badge>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </QueryState>
    );
};

const Medicines = ({ patientId }) => {
    const medicines = usePersonSection(patientId, "medications", { query: "?days=30" });

    return (
        <QueryState query={medicines}>
            {(data) => (
                <div className="grid-2">
                    <Card title="Today" tight>
                        {data.today.length === 0 ? (
                            <p className="subtle">No doses today.</p>
                        ) : (
                            <ul className="stack-sm" style={list}>
                                {data.today.map((dose) => (
                                    <li key={`${dose.scheduleId}-${dose.scheduledFor}`} className="list-item">
                                        <span>
                                            <strong>{dose.time}</strong> {dose.name} <span className="muted">{dose.dosage}</span>
                                        </span>
                                        <Badge tone={DOSE_TONE[dose.status]}>{DOSE_LABEL[dose.status]}</Badge>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>
                    <Card title="Last 30 days" tight>
                        <AdherenceView adherence={data.adherence} />
                    </Card>
                </div>
            )}
        </QueryState>
    );
};

const Appointments = ({ patientId }) => {
    const appointments = usePersonSection(patientId, "appointments");

    return (
        <QueryState query={appointments} empty={<EmptyState title="No appointments" />}>
            {(items) => (
                <ul className="stack-sm" style={list}>
                    {items.map((item) => (
                        <li key={item._id} className="list-item" style={{ flexWrap: "wrap" }}>
                            <div className="stack-sm" style={{ gap: 2 }}>
                                <strong>{item.doctorId?.userId?.name || "Doctor"}</strong>
                                <span className="subtle">
                                    {item.doctorId?.specialization} · {item.hospitalId?.hospitalName}
                                </span>
                                <span>{formatDateTime(item.appointmentDate)}</span>
                            </div>
                            <StatusBadge status={item.status} />
                        </li>
                    ))}
                </ul>
            )}
        </QueryState>
    );
};

const Emergencies = ({ patientId }) => {
    const emergencies = usePersonSection(patientId, "emergencies");

    return (
        <QueryState query={emergencies} empty={<EmptyState title="No SOS raised" />}>
            {(items) => (
                <ul className="stack-sm" style={list}>
                    {items.map((item) => (
                        <li key={item._id} className="list-item" style={{ flexWrap: "wrap" }}>
                            <div className="stack-sm" style={{ gap: 2 }}>
                                <strong>{humanize(item.emergencyType)} emergency</strong>
                                <span className="subtle">
                                    {formatDateTime(item.createdAt)}
                                    {item.hospitalId?.hospitalName && ` · ${item.hospitalId.hospitalName}`}
                                    {item.raisedBy?.name && ` · raised by ${item.raisedBy.name}`}
                                </span>
                            </div>
                            <StatusBadge status={item.status} />
                        </li>
                    ))}
                </ul>
            )}
        </QueryState>
    );
};

const Overview = ({ person }) => (
    <div className="stack">
        {person.activeEmergency && (
            <div className="alert alert-danger" role="alert">
                <Siren size={20} aria-hidden />
                <div className="stack-sm">
                    <strong>Active SOS · {humanize(person.activeEmergency.status)}</strong>
                    <span>
                        Raised {formatRelative(person.activeEmergency.createdAt)}
                        {person.activeEmergency.hospitalId?.hospitalName && ` · ${person.activeEmergency.hospitalId.hospitalName}`}
                        {person.activeEmergency.hospitalId?.phone && (
                            <>
                                {" · "}
                                <a href={`tel:${person.activeEmergency.hospitalId.phone}`}>Call hospital</a>
                            </>
                        )}
                    </span>
                </div>
            </div>
        )}
        <Card title="What they share with you" tight>
            <div className="row" style={{ gap: 6 }}>
                {person.scopes.map((scope) => (
                    <Badge key={scope} tone="brand">{SCOPE_LABEL[scope]}</Badge>
                ))}
            </div>
            <p className="subtle" style={{ marginTop: "var(--space-3)" }}>
                {person.expiresAt ? `Until ${formatDate(person.expiresAt)}.` : "Until they stop sharing."} Each time you look, it shows
                in their access log.
            </p>
        </Card>
        {person.latestVitals?.length > 0 && (
            <Card title="Latest readings" tight>
                <dl className="fact-list">
                    {person.latestVitals.map((vital) => (
                        <div key={vital.type}>
                            <dt>{vitalLabel(vital.type)}</dt>
                            <dd>
                                {vitalText(vital)} <span className="subtle">{formatRelative(vital.measuredAt)}</span>
                            </dd>
                        </div>
                    ))}
                </dl>
            </Card>
        )}
        {person.todayDoses && (
            <Card title="Medicines today" tight>
                <p>
                    {person.todayDoses.total
                        ? `${person.todayDoses.taken} of ${person.todayDoses.total} doses taken, ${person.todayDoses.missed} missed.`
                        : "No doses scheduled today."}
                    {person.todayDoses.nextDose && ` Next: ${person.todayDoses.nextDose.name} at ${person.todayDoses.nextDose.time}.`}
                </p>
            </Card>
        )}
    </div>
);

export const CaredPersonPage = () => {
    const { patientId } = useParams();
    const person = usePerson(patientId);
    const [tab, setTab] = useState("overview");

    if (person.isPending) return <Spinner />;

    if (person.isError) {
        return (
            <div className="stack">
                <Link to="/patient/family" className="row" style={{ gap: 6 }}>
                    <ArrowLeft size={16} aria-hidden /> Family
                </Link>
                {person.error.status === 403 ? (
                    <EmptyState icon={Lock} title="Not shared with you" description="This person isn't sharing their health updates with you any more." />
                ) : (
                    <ErrorState error={person.error} onRetry={() => person.refetch()} />
                )}
            </div>
        );
    }

    const data = person.data;
    const tabs = SECTIONS.filter((s) => !s.scope || data.scopes.includes(s.scope));

    return (
        <div className="stack">
            <Link to="/patient/family" className="row" style={{ gap: 6 }}>
                <ArrowLeft size={16} aria-hidden /> Family
            </Link>
            <PageHeader
                title={data.name}
                description={data.relationship ? `You are their ${data.relationship.toLowerCase()}.` : undefined}
                actions={
                    data.phone && (
                        <a className="btn btn-secondary" href={`tel:${data.phone}`}>
                            <Phone size={16} aria-hidden /> Call
                        </a>
                    )
                }
            />
            <Tabs tabs={tabs} value={tab} onChange={setTab} label="Sections" />
            {tab === "overview" && <Overview person={data} />}
            {tab === "vitals" && <Vitals patientId={patientId} />}
            {tab === "alerts" && <Alerts patientId={patientId} />}
            {tab === "medications" && <Medicines patientId={patientId} />}
            {tab === "appointments" && <Appointments patientId={patientId} />}
            {tab === "emergencies" && <Emergencies patientId={patientId} />}
        </div>
    );
};
