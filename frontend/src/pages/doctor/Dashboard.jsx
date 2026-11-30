import { useMemo } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck2, Inbox } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useAuth } from "../../lib/auth";
import { formatDate } from "../../lib/format";
import { Hero } from "../../components/Brand";
import { Card, EmptyState, ErrorState, Spinner, Stat } from "../../components/ui";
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

// Translation key for the time-of-day greeting.
const greetingKey = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "dashboard.greetingMorning";
    if (hour < 17) return "dashboard.greetingAfternoon";
    return "dashboard.greetingEvening";
};

const StatLink = ({ to, label, value }) => {
    const { t } = useTranslation("doctor");

    return (
        <Link to={to} className="dr-stat-link" aria-label={t("dashboard.statAria", { label, value })}>
            <Stat label={label} value={value} />
        </Link>
    );
};

const TodayContent = ({ profile }) => {
    const { t } = useTranslation("doctor");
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
                    label={t("dashboard.statRequests")}
                    value={appointments.isPending ? "…" : pending.length}
                />
                <StatLink
                    to="/doctor/appointments?tab=upcoming"
                    label={t("dashboard.statToday", { count: remaining })}
                    value={appointments.isPending ? "…" : today.length}
                />
                <StatLink
                    to="/doctor/patients"
                    label={t("dashboard.statPatients")}
                    value={patients.isPending ? "…" : patients.isError ? "—" : patients.data.length}
                />
            </div>

            {appointments.isPending && <Spinner />}
            {appointments.isError && (
                <ErrorState error={appointments.error} onRetry={() => appointments.refetch()} />
            )}

            {appointments.isSuccess && (
                <div className="grid-2" style={{ alignItems: "start" }}>
                    <Card
                        title={t("dashboard.todaySchedule")}
                        actions={<span className="subtle">{formatDate(new Date())}</span>}
                    >
                        <AppointmentList
                            label={t("dashboard.todaySchedule")}
                            appointments={today}
                            {...listProps}
                            empty={
                                <EmptyState
                                    icon={CalendarCheck2}
                                    title={t("dashboard.noTodayTitle")}
                                    description={t("dashboard.noTodayDescription")}
                                />
                            }
                        />
                    </Card>

                    <Card
                        title={t("dashboard.requestsTitle")}
                        actions={
                            pending.length > 0 && (
                                <Link to="/doctor/appointments?tab=requests" className="btn btn-ghost btn-sm">
                                    {t("common:actions.viewAll")}
                                </Link>
                            )
                        }
                    >
                        <AppointmentList
                            label={t("dashboard.pendingRequests")}
                            appointments={pending.slice(0, 5)}
                            showDate
                            {...listProps}
                            empty={
                                <EmptyState
                                    icon={Inbox}
                                    title={t("dashboard.caughtUpTitle")}
                                    description={t("dashboard.caughtUpDescription")}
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
    const { t } = useTranslation("doctor");
    const { user } = useAuth();
    const profile = useProfile();

    return (
        <>
            <Hero
                title={t(greetingKey(), { name: user?.name || t("dashboard.doctorFallback") })}
                description={
                    profile.data?.specialization
                        ? t("dashboard.subtitle", {
                              specialization: profile.data.specialization,
                              date: formatDate(new Date()),
                          })
                        : undefined
                }
            />
            <ProfileGate>{(data) => <TodayContent profile={data} />}</ProfileGate>
        </>
    );
};
