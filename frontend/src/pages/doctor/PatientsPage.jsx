import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Search, Users } from "lucide-react";
import { useTranslation } from "react-i18next";

import { formatDate } from "../../lib/format";
import { Badge, Card, EmptyState, PageHeader, QueryState } from "../../components/ui";
import { PatientSummary, ProfileGate } from "./shared";
import { daysUntil, idOf, patientName, scopeLabel, usePatients } from "./doctorData";

export const ExpiryBadge = ({ expiresAt }) => {
    const { t } = useTranslation("doctor");
    const days = daysUntil(expiresAt);
    const tone = days <= 3 ? "danger" : days <= 7 ? "warning" : undefined;
    return (
        <Badge tone={tone}>
            {days <= 1 ? t("patients.accessEndsToday") : t("patients.accessDaysLeft", { count: days })}
        </Badge>
    );
};

const PatientsContent = () => {
    const { t } = useTranslation("doctor");
    const patients = usePatients();
    const [search, setSearch] = useState("");
    const term = search.trim().toLowerCase();

    return (
        <Card>
            <div className="stack">
                <div className="row" style={{ gap: "var(--space-2)", flexWrap: "nowrap", maxWidth: 360 }}>
                    <Search size={18} aria-hidden className="muted" />
                    <label htmlFor="patient-search" className="visually-hidden">
                        {t("patients.searchLabel")}
                    </label>
                    <input
                        id="patient-search"
                        className="input"
                        type="search"
                        placeholder={t("patients.searchPlaceholder")}
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                    />
                </div>
                <QueryState
                    query={patients}
                    empty={
                        <EmptyState
                            icon={Users}
                            title={t("patients.emptyTitle")}
                            description={t("patients.emptyDescription")}
                        />
                    }
                >
                    {(grants) => {
                        const visible = grants.filter(
                            (grant) => !term || patientName(grant.patientId, t).toLowerCase().includes(term)
                        );

                        if (visible.length === 0) {
                            return <EmptyState icon={Search} title={t("patients.noMatches", { term: search.trim() })} />;
                        }

                        return (
                            <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                                {visible.map((grant) => (
                                    <li key={grant._id}>
                                        <Link
                                            to={`/doctor/patients/${idOf(grant.patientId)}`}
                                            className="dr-option"
                                            style={{ textDecoration: "none" }}
                                        >
                                            <div className="stack-sm" style={{ minWidth: 0 }}>
                                                <PatientSummary patient={grant.patientId} />
                                                <div className="dr-facts">
                                                    {grant.scopes.map((scope) => (
                                                        <Badge key={scope} tone="brand">
                                                            {scopeLabel(scope, t)}
                                                        </Badge>
                                                    ))}
                                                </div>
                                                {grant.purpose && (
                                                    <span className="subtle">
                                                        {t("patients.purpose", { purpose: grant.purpose })}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="stack-sm" style={{ alignItems: "flex-end" }}>
                                                <ExpiryBadge expiresAt={grant.expiresAt} />
                                                <span className="subtle">
                                                    {t("patients.until", { date: formatDate(grant.expiresAt) })}
                                                </span>
                                                <ChevronRight size={18} aria-hidden className="muted" />
                                            </div>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        );
                    }}
                </QueryState>
            </div>
        </Card>
    );
};

export const PatientsPage = () => {
    const { t } = useTranslation("doctor");

    return (
        <>
            <PageHeader title={t("patients.title")} description={t("patients.description")} />
            <ProfileGate>{() => <PatientsContent />}</ProfileGate>
        </>
    );
};
