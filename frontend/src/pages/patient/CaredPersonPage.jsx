import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Lock, Phone, Siren } from "lucide-react";
import { useTranslation } from "react-i18next";

import { TrendChart } from "../../components/TrendChart";
import { formatDate, formatDateTime, formatRelative } from "../../lib/format";
import { caregiverScopeLabel, emergencyTypeLabel, statusLabel } from "../../lib/labels";
import { vitalAlertText, vitalLabel } from "../../lib/vitals";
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
import {
    DOSE_LABEL_KEY,
    DOSE_TONE,
    dailyChartTitle,
    relationshipLabel,
    usePerson,
    usePersonSection,
    vitalText,
} from "./careData";
import { AdherenceView } from "./MedicinesPage";
import "./care.css";

// Tabs; labels in care.json under `person.section.*`.
const SECTIONS = [
    { value: "overview" },
    { value: "vitals", scope: "VIEW_VITALS" },
    { value: "alerts", scope: "VIEW_ALERTS" },
    { value: "medications", scope: "VIEW_MEDICATIONS" },
    { value: "appointments", scope: "VIEW_APPOINTMENTS" },
    { value: "emergencies", scope: "RECEIVE_SOS" },
];

const list = { listStyle: "none", margin: 0, padding: 0 };

const toPoints = (summary) =>
    summary.days.map((day) => ({
        date: day.date,
        values: summary.type === "BLOOD_PRESSURE" ? [day.systolicAvg, day.diastolicAvg] : [day.total ?? day.avg],
    }));

const Vitals = ({ patientId }) => {
    const { t } = useTranslation("care");
    const vitals = usePersonSection(patientId, "vitals", { query: "?days=30" });

    return (
        <QueryState query={vitals} empty={<EmptyState title={t("person.vitals.empty")} />}>
            {(summaries) => (
                <div className="stack">
                    {summaries.map((s) => (
                        <Card key={s.type} title={vitalLabel(s.type)} tight>
                            <TrendChart
                                title={dailyChartTitle(t, s.type)}
                                unit={s.unit}
                                points={toPoints(s)}
                                series={
                                    s.type === "BLOOD_PRESSURE"
                                        ? [{ label: t("health.systolic") }, { label: t("health.diastolic") }]
                                        : undefined
                                }
                            />
                            {s.latest && (
                                <span className="subtle">
                                    {t("person.vitals.latest", {
                                        value: vitalText({ type: s.type, unit: s.unit, ...s.latest }),
                                        time: formatDateTime(s.latest.measuredAt),
                                    })}
                                </span>
                            )}
                        </Card>
                    ))}
                    <p className="disclaimer">{t("person.vitals.wearableNote")}</p>
                </div>
            )}
        </QueryState>
    );
};

const Alerts = ({ patientId }) => {
    const { t } = useTranslation("care");
    const alerts = usePersonSection(patientId, "alerts");

    return (
        <QueryState query={alerts} empty={<EmptyState title={t("person.alerts.empty")} />}>
            {(items) => (
                <ul className="stack-sm" style={list}>
                    {items.map((alert) => (
                        <li key={alert._id} className="list-item" style={{ flexWrap: "wrap" }}>
                            <div className="stack-sm" style={{ gap: 2 }}>
                                <strong>{vitalAlertText(alert)}</strong>
                                <span className="subtle">{formatDateTime(alert.measuredAt || alert.createdAt)}</span>
                            </div>
                            <div className="row" style={{ gap: 6 }}>
                                <StatusBadge status={alert.severity} />
                                <Badge tone={alert.status === "OPEN" ? "warning" : "success"}>
                                    {alert.status === "OPEN" ? t("person.alerts.open") : t("person.alerts.reviewed")}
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
    const { t } = useTranslation("care");
    const medicines = usePersonSection(patientId, "medications", { query: "?days=30" });

    return (
        <QueryState query={medicines}>
            {(data) => (
                <div className="grid-2">
                    <Card title={t("person.medicines.today")} tight>
                        {data.today.length === 0 ? (
                            <p className="subtle">{t("person.medicines.noDosesToday")}</p>
                        ) : (
                            <ul className="stack-sm" style={list}>
                                {data.today.map((dose) => (
                                    <li key={`${dose.scheduleId}-${dose.scheduledFor}`} className="list-item">
                                        <span>
                                            <strong>{dose.time}</strong> {dose.name} <span className="muted">{dose.dosage}</span>
                                        </span>
                                        <Badge tone={DOSE_TONE[dose.status]}>{t(DOSE_LABEL_KEY[dose.status])}</Badge>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>
                    <Card title={t("person.medicines.last30Days")} tight>
                        <AdherenceView adherence={data.adherence} />
                    </Card>
                </div>
            )}
        </QueryState>
    );
};

const Appointments = ({ patientId }) => {
    const { t } = useTranslation("care");
    const appointments = usePersonSection(patientId, "appointments");

    return (
        <QueryState query={appointments} empty={<EmptyState title={t("person.appointments.empty")} />}>
            {(items) => (
                <ul className="stack-sm" style={list}>
                    {items.map((item) => (
                        <li key={item._id} className="list-item" style={{ flexWrap: "wrap" }}>
                            <div className="stack-sm" style={{ gap: 2 }}>
                                <strong>{item.doctorId?.userId?.name || t("person.appointments.doctor")}</strong>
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
    const { t } = useTranslation("care");
    const emergencies = usePersonSection(patientId, "emergencies");

    return (
        <QueryState query={emergencies} empty={<EmptyState title={t("person.sos.empty")} />}>
            {(items) => (
                <ul className="stack-sm" style={list}>
                    {items.map((item) => (
                        <li key={item._id} className="list-item" style={{ flexWrap: "wrap" }}>
                            <div className="stack-sm" style={{ gap: 2 }}>
                                <strong>{t("person.sos.typeEmergency", { type: emergencyTypeLabel(item.emergencyType) })}</strong>
                                <span className="subtle">
                                    {formatDateTime(item.createdAt)}
                                    {item.hospitalId?.hospitalName && ` · ${item.hospitalId.hospitalName}`}
                                    {item.raisedBy?.name && ` · ${t("person.sos.raisedBy", { name: item.raisedBy.name })}`}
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

const Overview = ({ person }) => {
    const { t } = useTranslation("care");
    const emergency = person.activeEmergency;
    const doses = person.todayDoses;

    return (
        <div className="stack">
            {emergency && (
                <div className="alert alert-danger" role="alert">
                    <Siren size={20} aria-hidden />
                    <div className="stack-sm">
                        <strong>{t("family.sos.active", { status: statusLabel(emergency.status) })}</strong>
                        <span>
                            {t("person.sos.raised", { time: formatRelative(emergency.createdAt) })}
                            {emergency.hospitalId?.hospitalName && ` · ${emergency.hospitalId.hospitalName}`}
                            {emergency.hospitalId?.phone && (
                                <>
                                    {" · "}
                                    <a href={`tel:${emergency.hospitalId.phone}`}>{t("person.sos.callHospital")}</a>
                                </>
                            )}
                        </span>
                    </div>
                </div>
            )}
            <Card title={t("person.overview.sharedTitle")} tight>
                <div className="row" style={{ gap: 6 }}>
                    {person.scopes.map((scope) => (
                        <Badge key={scope} tone="brand">{caregiverScopeLabel(scope)}</Badge>
                    ))}
                </div>
                <p className="subtle" style={{ marginTop: "var(--space-3)" }}>
                    {person.expiresAt
                        ? t("person.overview.sharedUntil", { date: formatDate(person.expiresAt) })
                        : t("person.overview.sharedUntilStopped")}
                </p>
            </Card>
            {person.latestVitals?.length > 0 && (
                <Card title={t("person.overview.latestReadings")} tight>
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
            {doses && (
                <Card title={t("family.person.medicinesToday")} tight>
                    <p>
                        {doses.total
                            ? t("person.overview.dosesSummary", { count: doses.total, taken: doses.taken, missed: doses.missed })
                            : t("person.overview.noDosesToday")}
                        {doses.nextDose &&
                            ` ${t("person.overview.nextDose", { name: doses.nextDose.name, time: doses.nextDose.time })}`}
                    </p>
                </Card>
            )}
        </div>
    );
};

export const CaredPersonPage = () => {
    const { t } = useTranslation("care");
    const { patientId } = useParams();
    const person = usePerson(patientId);
    const [tab, setTab] = useState("overview");

    if (person.isPending) return <Spinner />;

    if (person.isError) {
        return (
            <div className="stack">
                <Link to="/patient/family" className="row" style={{ gap: 6 }}>
                    <ArrowLeft size={16} aria-hidden /> {t("person.backToFamily")}
                </Link>
                {person.error.status === 403 ? (
                    <EmptyState icon={Lock} title={t("person.notShared.title")} description={t("person.notShared.text")} />
                ) : (
                    <ErrorState error={person.error} onRetry={() => person.refetch()} />
                )}
            </div>
        );
    }

    const data = person.data;
    const tabs = SECTIONS.filter((s) => !s.scope || data.scopes.includes(s.scope)).map((s) => ({
        value: s.value,
        label: t(`person.section.${s.value}`),
    }));

    return (
        <div className="stack">
            <Link to="/patient/family" className="row" style={{ gap: 6 }}>
                <ArrowLeft size={16} aria-hidden /> {t("person.backToFamily")}
            </Link>
            <PageHeader
                title={data.name}
                description={
                    data.relationship
                        ? t("person.youAreTheir", { relationship: relationshipLabel(t, data.relationship).toLowerCase() })
                        : undefined
                }
                actions={
                    data.phone && (
                        <a className="btn btn-secondary" href={`tel:${data.phone}`}>
                            <Phone size={16} aria-hidden /> {t("common:actions.call")}
                        </a>
                    )
                }
            />
            <Tabs tabs={tabs} value={tab} onChange={setTab} label={t("person.sectionsLabel")} />
            {tab === "overview" && <Overview person={data} />}
            {tab === "vitals" && <Vitals patientId={patientId} />}
            {tab === "alerts" && <Alerts patientId={patientId} />}
            {tab === "medications" && <Medicines patientId={patientId} />}
            {tab === "appointments" && <Appointments patientId={patientId} />}
            {tab === "emergencies" && <Emergencies patientId={patientId} />}
        </div>
    );
};
