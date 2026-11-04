import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Search, Users } from "lucide-react";

import { formatDate } from "../../lib/format";
import { Badge, Card, EmptyState, PageHeader, QueryState } from "../../components/ui";
import { PatientSummary, ProfileGate } from "./shared";
import { SCOPE_LABELS, daysUntil, idOf, patientName, usePatients } from "./doctorData";

export const ExpiryBadge = ({ expiresAt }) => {
    const days = daysUntil(expiresAt);
    const tone = days <= 3 ? "danger" : days <= 7 ? "warning" : undefined;
    return (
        <Badge tone={tone}>
            {days <= 1 ? "Access ends today" : `Access for ${days} more days`}
        </Badge>
    );
};

const PatientsContent = () => {
    const patients = usePatients();
    const [search, setSearch] = useState("");
    const term = search.trim().toLowerCase();

    return (
        <Card>
            <div className="stack">
                <div className="row" style={{ gap: "var(--space-2)", flexWrap: "nowrap", maxWidth: 360 }}>
                    <Search size={18} aria-hidden className="muted" />
                    <label htmlFor="patient-search" className="visually-hidden">
                        Search patients
                    </label>
                    <input
                        id="patient-search"
                        className="input"
                        type="search"
                        placeholder="Search by name"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                    />
                </div>
                <QueryState
                    query={patients}
                    empty={
                        <EmptyState
                            icon={Users}
                            title="No patients are sharing records with you"
                            description="Patients can share their records when booking, or from their consent settings. Access ends automatically when it expires or the patient revokes it."
                        />
                    }
                >
                    {(grants) => {
                        const visible = grants.filter(
                            (grant) => !term || patientName(grant.patientId).toLowerCase().includes(term)
                        );

                        if (visible.length === 0) {
                            return <EmptyState icon={Search} title={`No patients match “${search.trim()}”`} />;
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
                                                            {SCOPE_LABELS[scope] || scope}
                                                        </Badge>
                                                    ))}
                                                </div>
                                                {grant.purpose && <span className="subtle">Purpose: {grant.purpose}</span>}
                                            </div>
                                            <div className="stack-sm" style={{ alignItems: "flex-end" }}>
                                                <ExpiryBadge expiresAt={grant.expiresAt} />
                                                <span className="subtle">until {formatDate(grant.expiresAt)}</span>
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

export const PatientsPage = () => (
    <>
        <PageHeader
            title="My patients"
            description="Patients who have shared their health records with you. You only see what each patient has allowed."
        />
        <ProfileGate>{() => <PatientsContent />}</ProfileGate>
    </>
);
