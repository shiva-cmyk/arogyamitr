import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarClock, CalendarX2, History, Inbox, Search } from "lucide-react";
import { useTranslation } from "react-i18next";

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

// Text for each tab lives under doctor:appointments.tabs.<value>.*
const TABS = [
    {
        value: "requests",
        statuses: ["PENDING"],
        sort: byDateAsc,
        icon: Inbox,
        hasDescription: true,
    },
    {
        value: "upcoming",
        statuses: ["CONFIRMED"],
        sort: byDateAsc,
        icon: CalendarClock,
        hasDescription: true,
    },
    {
        value: "past",
        statuses: ["COMPLETED"],
        sort: byDateDesc,
        icon: History,
        hasDescription: false,
    },
    {
        value: "closed",
        statuses: ["CANCELLED", "REJECTED"],
        sort: byDateDesc,
        icon: CalendarX2,
        hasDescription: false,
    },
];

const AppointmentsContent = ({ profile }) => {
    const { t } = useTranslation("doctor");
    const [params, setParams] = useSearchParams();
    const [search, setSearch] = useState("");
    const tab = TABS.find((item) => item.value === params.get("tab")) || TABS[0];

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
        TABS.forEach((item) => {
            result[item.value] = (appointments.data || []).filter((a) => item.statuses.includes(a.status)).length;
        });
        return result;
    }, [appointments.data]);

    const tabLabel = (value) => t(`appointments.tabs.${value}.label`);
    const tabs = TABS.map((item) => ({
        value: item.value,
        label: counts[item.value]
            ? t("appointments.tabWithCount", { label: tabLabel(item.value), count: counts[item.value] })
            : tabLabel(item.value),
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
                            label={t("appointments.statusTabs")}
                            onChange={(value) => setParams({ tab: value }, { replace: true })}
                        />
                    </div>
                    <div className="field" style={{ maxWidth: 360 }}>
                        <label htmlFor="appointment-search" className="visually-hidden">
                            {t("appointments.searchLabel")}
                        </label>
                        <div className="row" style={{ gap: "var(--space-2)", flexWrap: "nowrap" }}>
                            <Search size={18} aria-hidden className="muted" />
                            <input
                                id="appointment-search"
                                className="input"
                                type="search"
                                placeholder={t("appointments.searchPlaceholder")}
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
                                        patientName(a.patientId, t).toLowerCase().includes(term) ||
                                        (a.reason || "").toLowerCase().includes(term)
                                )
                                .sort(tab.sort);

                            return (
                                <AppointmentList
                                    label={t(`appointments.tabs.${tab.value}.listLabel`)}
                                    appointments={visible}
                                    showDate
                                    canPrescribe={profile.isVerified}
                                    consentedIds={consentedIds}
                                    prescribedIds={prescribedIds}
                                    empty={
                                        term ? (
                                            <EmptyState
                                                icon={Search}
                                                title={t("appointments.noMatches", { term: search.trim() })}
                                            />
                                        ) : (
                                            <EmptyState
                                                icon={tab.icon}
                                                title={t(`appointments.tabs.${tab.value}.emptyTitle`)}
                                                description={
                                                    tab.hasDescription
                                                        ? t(`appointments.tabs.${tab.value}.emptyDescription`)
                                                        : undefined
                                                }
                                            />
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

export const AppointmentsPage = () => {
    const { t } = useTranslation("doctor");

    return (
        <>
            <PageHeader title={t("appointments.title")} description={t("appointments.description")} />
            <ProfileGate>{(profile) => <AppointmentsContent profile={profile} />}</ProfileGate>
        </>
    );
};
