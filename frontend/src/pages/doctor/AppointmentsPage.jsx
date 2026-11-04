import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarClock, CalendarX2, History, Inbox, Search } from "lucide-react";

import { Card, EmptyState, PageHeader, QueryState, Tabs } from "../../components/ui";
import { AppointmentList, ProfileGate, VerificationBanner } from "./shared";
import {
    byDateAsc,
    byDateDesc,
    idOf,
    patientName,
    useAppointments,
    usePatients,
    usePrescriptions,
} from "./doctorData";

const TABS = [
    {
        value: "requests",
        label: "Requests",
        statuses: ["PENDING"],
        sort: byDateAsc,
        empty: { icon: Inbox, title: "No pending requests", description: "New booking requests appear here for you to confirm or reject." },
    },
    {
        value: "upcoming",
        label: "Upcoming",
        statuses: ["CONFIRMED"],
        sort: byDateAsc,
        empty: { icon: CalendarClock, title: "No confirmed appointments", description: "Confirmed bookings show here until you complete them." },
    },
    {
        value: "past",
        label: "Completed",
        statuses: ["COMPLETED"],
        sort: byDateDesc,
        empty: { icon: History, title: "No completed consultations yet" },
    },
    {
        value: "closed",
        label: "Cancelled / rejected",
        statuses: ["CANCELLED", "REJECTED"],
        sort: byDateDesc,
        empty: { icon: CalendarX2, title: "Nothing cancelled or rejected" },
    },
];

const AppointmentsContent = ({ profile }) => {
    const [params, setParams] = useSearchParams();
    const [search, setSearch] = useState("");
    const tab = TABS.find((t) => t.value === params.get("tab")) || TABS[0];

    const appointments = useAppointments();
    const patients = usePatients();
    const prescriptions = usePrescriptions();

    const consentedIds = useMemo(
        () => new Set((patients.data || []).map((grant) => idOf(grant.patientId))),
        [patients.data]
    );
    const prescribedIds = useMemo(
        () => new Set((prescriptions.data || []).map((rx) => idOf(rx.appointmentId))),
        [prescriptions.data]
    );

    const counts = useMemo(() => {
        const result = {};
        TABS.forEach((t) => {
            result[t.value] = (appointments.data || []).filter((a) => t.statuses.includes(a.status)).length;
        });
        return result;
    }, [appointments.data]);

    const tabs = TABS.map((t) => ({
        value: t.value,
        label: counts[t.value] ? `${t.label} (${counts[t.value]})` : t.label,
    }));

    const term = search.trim().toLowerCase();

    return (
        <div className="stack">
            <VerificationBanner profile={profile} />
            <Card>
                <div className="stack">
                    <div className="dr-shrink">
                        <Tabs
                            tabs={tabs}
                            value={tab.value}
                            label="Appointment status"
                            onChange={(value) => setParams({ tab: value }, { replace: true })}
                        />
                    </div>
                    <div className="field" style={{ maxWidth: 360 }}>
                        <label htmlFor="appointment-search" className="visually-hidden">
                            Search by patient or reason
                        </label>
                        <div className="row" style={{ gap: "var(--space-2)", flexWrap: "nowrap" }}>
                            <Search size={18} aria-hidden className="muted" />
                            <input
                                id="appointment-search"
                                className="input"
                                type="search"
                                placeholder="Search patient or reason"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                            />
                        </div>
                    </div>
                    <QueryState query={appointments}>
                        {(items) => {
                            const visible = items
                                .filter((a) => tab.statuses.includes(a.status))
                                .filter(
                                    (a) =>
                                        !term ||
                                        patientName(a.patientId).toLowerCase().includes(term) ||
                                        (a.reason || "").toLowerCase().includes(term)
                                )
                                .sort(tab.sort);

                            return (
                                <AppointmentList
                                    label={`${tab.label} appointments`}
                                    appointments={visible}
                                    showDate
                                    canPrescribe={profile.isVerified}
                                    consentedIds={consentedIds}
                                    prescribedIds={prescribedIds}
                                    empty={
                                        term ? (
                                            <EmptyState icon={Search} title={`No matches for “${search.trim()}”`} />
                                        ) : (
                                            <EmptyState {...tab.empty} />
                                        )
                                    }
                                />
                            );
                        }}
                    </QueryState>
                </div>
            </Card>
        </div>
    );
};

export const AppointmentsPage = () => (
    <>
        <PageHeader
            title="Appointments"
            description="Confirm requests, complete consultations and follow up with prescriptions."
        />
        <ProfileGate>{(profile) => <AppointmentsContent profile={profile} />}</ProfileGate>
    </>
);
