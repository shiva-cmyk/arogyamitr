import { Link } from "react-router-dom";
import { CalendarDays, FileUp, Pill, Search, Siren, UserRoundPlus } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Hero } from "../../components/Brand";
import { useAuth } from "../../lib/auth";
import { useActingFor } from "../../lib/actingFor";
import { MedicinesCard } from "./MedicinesCard";
import { formatDate, formatDateTime, formatRelative } from "../../lib/format";
import { statusLabel } from "../../lib/labels";
import {
    Card,
    EmptyState,
    MedicalDisclaimer,
    QueryState,
    StatusBadge,
} from "../../components/ui";
import {
    doctorName,
    findActiveEmergency,
    isUpcomingAppointment,
    useAppointments,
    useEmergencies,
    usePrescriptions,
    useProfile,
} from "./patientData";

// Key under `patient:dashboard.greeting` for the time of day.
const greetingKey = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "morning";
    if (hour < 17) return "afternoon";
    return "evening";
};

const ActiveEmergencyBanner = () => {
    const { t } = useTranslation("patient");
    const emergencies = useEmergencies({ refetchInterval: 30000 });
    const active = findActiveEmergency(emergencies.data);

    if (!active) return null;

    return (
        <div className="alert alert-danger" role="alert">
            <Siren size={22} aria-hidden />
            <div className="stack-sm" style={{ flex: 1 }}>
                <strong>{t("dashboard.activeEmergency.title")}</strong>
                <span>{t("dashboard.activeEmergency.body", { status: statusLabel(active.status) })}</span>
            </div>
            <Link className="btn btn-danger btn-sm" to="/patient/sos">
                {t("dashboard.activeEmergency.open")}
            </Link>
        </div>
    );
};

const OnboardingCard = () => {
    const { t } = useTranslation("patient");

    return (
        <Card>
            <div className="row" style={{ alignItems: "flex-start" }}>
                <UserRoundPlus size={28} aria-hidden style={{ color: "var(--brand-600)" }} />
                <div className="stack-sm" style={{ flex: 1, minWidth: 220 }}>
                    <h2>{t("dashboard.onboarding.title")}</h2>
                    <p className="muted">{t("dashboard.onboarding.body")}</p>
                    <div>
                        <Link className="btn btn-primary" to="/patient/profile">
                            {t("profileRequired.create")}
                        </Link>
                    </div>
                </div>
            </div>
        </Card>
    );
};

const QUICK_ACTIONS = [
    { to: "/patient/doctors", labelKey: "dashboard.quickActions.findDoctor", icon: Search },
    { to: "/patient/reports", labelKey: "dashboard.quickActions.uploadReport", icon: FileUp },
    { to: "/patient/appointments", labelKey: "dashboard.quickActions.myAppointments", icon: CalendarDays },
];

const QuickActions = () => {
    const { t } = useTranslation("patient");

    return (
        <nav aria-label={t("dashboard.quickActions.label")} className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            {QUICK_ACTIONS.map(({ to, labelKey, icon: Icon }) => (
                <Link key={to} to={to} className="btn btn-secondary btn-lg quick-action" style={{ justifyContent: "flex-start" }}>
                    <Icon size={20} aria-hidden /> {t(labelKey)}
                </Link>
            ))}
            <Link to="/patient/sos" className="btn btn-lg sos-button" style={{ justifyContent: "flex-start", color: "var(--surface)" }}>
                <Siren size={20} aria-hidden /> {t("common:shell.emergencySos")}
            </Link>
        </nav>
    );
};

const UpcomingAppointments = () => {
    const { t } = useTranslation("patient");
    const appointments = useAppointments();

    return (
        <Card title={t("dashboard.upcoming.title")} actions={<Link to="/patient/appointments">{t("common:actions.viewAll")}</Link>}>
            <QueryState
                query={appointments}
                isEmpty={(items) => !items.some(isUpcomingAppointment)}
                empty={
                    <EmptyState
                        icon={CalendarDays}
                        title={t("dashboard.upcoming.empty")}
                        action={
                            <Link className="btn btn-secondary btn-sm" to="/patient/doctors">
                                {t("dashboard.quickActions.findDoctor")}
                            </Link>
                        }
                    />
                }
            >
                {(items) => (
                    <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                        {items
                            .filter(isUpcomingAppointment)
                            .slice(0, 3)
                            .map((item) => (
                                <li key={item._id} className="list-item">
                                    <div className="stack-sm" style={{ gap: 2 }}>
                                        <strong>{doctorName(item.doctorId)}</strong>
                                        <span className="subtle">
                                            {item.doctorId?.specialization} · {item.hospitalId?.hospitalName}
                                        </span>
                                        <span>
                                            {formatDateTime(item.appointmentDate)}{" "}
                                            <span className="subtle">({formatRelative(item.appointmentDate)})</span>
                                        </span>
                                    </div>
                                    <StatusBadge status={item.status} />
                                </li>
                            ))}
                    </ul>
                )}
            </QueryState>
        </Card>
    );
};

const LatestPrescription = () => {
    const { t } = useTranslation("patient");
    const prescriptions = usePrescriptions();

    return (
        <Card title={t("dashboard.latestPrescription.title")} actions={<Link to="/patient/prescriptions">{t("common:actions.viewAll")}</Link>}>
            <QueryState
                query={prescriptions}
                empty={
                    <EmptyState
                        icon={Pill}
                        title={t("dashboard.latestPrescription.emptyTitle")}
                        description={t("dashboard.latestPrescription.emptyBody")}
                    />
                }
            >
                {(items) => {
                    const latest = [...items].sort(
                        (a, b) => new Date(b.prescriptionDate) - new Date(a.prescriptionDate)
                    )[0];

                    return (
                        <div className="stack-sm">
                            <div className="row-between">
                                <strong>{doctorName(latest.doctorId)}</strong>
                                <StatusBadge status={latest.status} />
                            </div>
                            <span className="subtle">
                                {formatDate(latest.prescriptionDate)} · {latest.hospitalId?.hospitalName}
                            </span>
                            {latest.diagnosis && <p>{latest.diagnosis}</p>}
                            <ul style={{ margin: 0, paddingLeft: "1.2em" }}>
                                {(latest.medicines || []).map((medicine) => (
                                    <li key={medicine._id || medicine.name}>
                                        <strong>{medicine.name}</strong> {medicine.dosage} — {medicine.frequency}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    );
                }}
            </QueryState>
        </Card>
    );
};

export const Dashboard = () => {
    const { t } = useTranslation("patient");
    const { user } = useAuth();
    const actingFor = useActingFor();
    const profile = useProfile();
    const firstName = (actingFor?.name || user?.name)?.split(" ")[0];
    const hasProfile = Boolean(profile.data);
    const greeting = greetingKey();

    return (
        <div className="stack">
            <Hero
                eyebrow={t("dashboard.eyebrow")}
                title={
                    firstName
                        ? t(`dashboard.greeting.${greeting}Name`, { name: firstName })
                        : t(`dashboard.greeting.${greeting}`)
                }
                description={t("dashboard.description")}
            />

            <ActiveEmergencyBanner />

            {profile.isSuccess && !hasProfile && <OnboardingCard />}

            <QuickActions />

            {hasProfile && (
                <div className="grid-2">
                    <MedicinesCard />
                    <UpcomingAppointments />
                    <LatestPrescription />
                </div>
            )}

            <MedicalDisclaimer />
        </div>
    );
};
