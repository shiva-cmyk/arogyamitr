import { Link } from "react-router-dom";
import { CalendarDays, FileUp, Pill, Search, Siren, UserRoundPlus } from "lucide-react";

import { useAuth } from "../../lib/auth";
import { useActingFor } from "../../lib/actingFor";
import { MedicinesCard } from "./MedicinesCard";
import { formatDate, formatDateTime, formatRelative } from "../../lib/format";
import {
    Card,
    EmptyState,
    MedicalDisclaimer,
    PageHeader,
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

const greeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
};

const ActiveEmergencyBanner = () => {
    const emergencies = useEmergencies({ refetchInterval: 30000 });
    const active = findActiveEmergency(emergencies.data);

    if (!active) return null;

    return (
        <div className="alert alert-danger" role="alert">
            <Siren size={22} aria-hidden />
            <div className="stack-sm" style={{ flex: 1 }}>
                <strong>You have an active emergency</strong>
                <span>
                    Status: {active.status.replace(/_/g, " ").toLowerCase()}. Follow the
                    ambulance and hospital updates live.
                </span>
            </div>
            <Link className="btn btn-danger btn-sm" to="/patient/sos">
                Open tracking
            </Link>
        </div>
    );
};

const OnboardingCard = () => (
    <Card>
        <div className="row" style={{ alignItems: "flex-start" }}>
            <UserRoundPlus size={28} aria-hidden style={{ color: "var(--brand-600)" }} />
            <div className="stack-sm" style={{ flex: 1, minWidth: 220 }}>
                <h2>Welcome! Let's set up your health profile</h2>
                <p className="muted">
                    Add your date of birth, blood group, allergies and an emergency contact.
                    Doctors and ambulance teams use this to care for you safely, and you need
                    it to book appointments, upload reports or send an SOS with your details.
                </p>
                <div>
                    <Link className="btn btn-primary" to="/patient/profile">
                        Create my profile
                    </Link>
                </div>
            </div>
        </div>
    </Card>
);

const QuickActions = () => {
    const actions = [
        { to: "/patient/doctors", label: "Find a doctor", icon: Search },
        { to: "/patient/reports", label: "Upload a report", icon: FileUp },
        { to: "/patient/appointments", label: "My appointments", icon: CalendarDays },
    ];

    return (
        <nav aria-label="Quick actions" className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            {actions.map(({ to, label, icon: Icon }) => (
                <Link key={to} to={to} className="btn btn-secondary btn-lg" style={{ justifyContent: "flex-start" }}>
                    <Icon size={20} aria-hidden /> {label}
                </Link>
            ))}
            <Link to="/patient/sos" className="btn btn-lg sos-button" style={{ justifyContent: "flex-start", color: "var(--surface)" }}>
                <Siren size={20} aria-hidden /> Emergency SOS
            </Link>
        </nav>
    );
};

const UpcomingAppointments = () => {
    const appointments = useAppointments();

    return (
        <Card title="Upcoming appointments" actions={<Link to="/patient/appointments">View all</Link>}>
            <QueryState
                query={appointments}
                isEmpty={(items) => !items.some(isUpcomingAppointment)}
                empty={
                    <EmptyState
                        icon={CalendarDays}
                        title="No upcoming appointments"
                        action={<Link className="btn btn-secondary btn-sm" to="/patient/doctors">Find a doctor</Link>}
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
    const prescriptions = usePrescriptions();

    return (
        <Card title="Latest prescription" actions={<Link to="/patient/prescriptions">View all</Link>}>
            <QueryState
                query={prescriptions}
                empty={<EmptyState icon={Pill} title="No prescriptions yet" description="Prescriptions from your doctors will appear here." />}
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
    const { user } = useAuth();
    const actingFor = useActingFor();
    const profile = useProfile();
    const firstName = (actingFor?.name || user?.name)?.split(" ")[0];
    const hasProfile = Boolean(profile.data);

    return (
        <div className="stack">
            <PageHeader
                title={`${greeting()}${firstName ? `, ${firstName}` : ""}`}
                description="Your health at a glance."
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
