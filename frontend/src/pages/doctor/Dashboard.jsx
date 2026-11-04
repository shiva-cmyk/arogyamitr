import { useMemo } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck2, Inbox } from "lucide-react";

import { useAuth } from "../../lib/auth";
import { formatDate } from "../../lib/format";
import { Card, EmptyState, ErrorState, PageHeader, Spinner, Stat } from "../../components/ui";
import { AppointmentList, ProfileGate, VerificationBanner } from "./shared";
import {
    byDateAsc,
    idOf,
    sameLocalDay,
    useAppointments,
    usePatients,
    usePrescriptions,
    useProfile,
} from "./doctorData";

const greeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
};

const StatLink = ({ to, label, value }) => (
    <Link to={to} className="dr-stat-link" aria-label={`${label}: ${value}`}>
        <Stat label={label} value={value} />
    </Link>
);

const TodayContent = ({ profile }) => {
    const appointments = useAppointments();
    const patients = usePatients();
    const prescriptions = usePrescriptions();

    const { today, pending } = useMemo(() => {
        const list = appointments.data || [];
        return {
            today: list
                .filter((a) => sameLocalDay(a.appointmentDate) && ["CONFIRMED", "COMPLETED"].includes(a.status))
                .sort(byDateAsc),
            pending: list
                .filter((a) => a.status === "PENDING" && new Date(a.appointmentDate) >= startOfToday())
                .sort(byDateAsc),
        };
    }, [appointments.data]);

    const consentedIds = useMemo(
        () => new Set((patients.data || []).map((grant) => idOf(grant.patientId))),
        [patients.data]
    );
    const prescribedIds = useMemo(
        () => new Set((prescriptions.data || []).map((rx) => idOf(rx.appointmentId))),
        [prescriptions.data]
    );

    const remaining = today.filter((a) => a.status === "CONFIRMED").length;
    const listProps = {
        canPrescribe: profile.isVerified,
        consentedIds,
        prescribedIds,
    };

    return (
        <div className="stack">
            <VerificationBanner profile={profile} />

            <div className="dr-stats">
                <StatLink
                    to="/doctor/appointments?tab=requests"
                    label="Requests to review"
                    value={appointments.isPending ? "…" : pending.length}
                />
                <StatLink
                    to="/doctor/appointments?tab=upcoming"
                    label={`Today · ${remaining} still to see`}
                    value={appointments.isPending ? "…" : today.length}
                />
                <StatLink
                    to="/doctor/patients"
                    label="Patients sharing records"
                    value={patients.isPending ? "…" : patients.isError ? "—" : patients.data.length}
                />
            </div>

            {appointments.isPending && <Spinner />}
            {appointments.isError && (
                <ErrorState error={appointments.error} onRetry={() => appointments.refetch()} />
            )}

            {appointments.isSuccess && (
                <div className="grid-2" style={{ alignItems: "start" }}>
                    <Card title={`Today's schedule`} actions={<span className="subtle">{formatDate(new Date())}</span>}>
                        <AppointmentList
                            label="Today's schedule"
                            appointments={today}
                            {...listProps}
                            empty={
                                <EmptyState
                                    icon={CalendarCheck2}
                                    title="No confirmed appointments today"
                                    description="Confirmed bookings for today show up here in time order."
                                />
                            }
                        />
                    </Card>

                    <Card
                        title="Requests needing action"
                        actions={
                            pending.length > 0 && (
                                <Link to="/doctor/appointments?tab=requests" className="btn btn-ghost btn-sm">
                                    View all
                                </Link>
                            )
                        }
                    >
                        <AppointmentList
                            label="Pending requests"
                            appointments={pending.slice(0, 5)}
                            showDate
                            {...listProps}
                            empty={
                                <EmptyState
                                    icon={Inbox}
                                    title="You're all caught up"
                                    description="New booking requests appear here."
                                />
                            }
                        />
                    </Card>
                </div>
            )}
        </div>
    );
};

const startOfToday = () => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    return date;
};

export const Dashboard = () => {
    const { user } = useAuth();
    const profile = useProfile();

    return (
        <>
            <PageHeader
                title={`${greeting()}, ${user?.name || "Doctor"}`}
                description={profile.data?.specialization ? `${profile.data.specialization} · ${formatDate(new Date())}` : undefined}
            />
            <ProfileGate>{(data) => <TodayContent profile={data} />}</ProfileGate>
        </>
    );
};
