import {
    CalendarDays,
    FileText,
    HeartPulse,
    House,
    Pill,
    Search,
    ShieldCheck,
    Siren,
    Tablets,
    UserRound,
    UsersRound,
} from "lucide-react";

import { lazyPage } from "../../lib/lazyPage";

const AppointmentsPage = lazyPage(() => import("./AppointmentsPage"), "AppointmentsPage");
const Dashboard = lazyPage(() => import("./Dashboard"), "Dashboard");
const DoctorsPage = lazyPage(() => import("./DoctorsPage"), "DoctorsPage");
const PrescriptionsPage = lazyPage(() => import("./PrescriptionsPage"), "PrescriptionsPage");
const PrivacyPage = lazyPage(() => import("./PrivacyPage"), "PrivacyPage");
const ProfilePage = lazyPage(() => import("./ProfilePage"), "ProfilePage");
const ReportsPage = lazyPage(() => import("./ReportsPage"), "ReportsPage");
const HealthPage = lazyPage(() => import("./HealthPage"), "HealthPage");
const MedicinesPage = lazyPage(() => import("./MedicinesPage"), "MedicinesPage");
const FamilyPage = lazyPage(() => import("./FamilyPage"), "FamilyPage");
const CaredPersonPage = lazyPage(() => import("./CaredPersonPage"), "CaredPersonPage");
const SosPage = lazyPage(() => import("./emergency/SosPage"), "SosPage");
// Shows the "Acting for <name>" banner on every patient page.
const ActingForFrame = lazyPage(() => import("./ActingForFrame"), "ActingForFrame");
const ConsultationPage = lazyPage(() => import("./ConsultationPage"), "ConsultationPage");

export const nav = [
    { path: "", labelKey: "patient:nav.home", icon: House },
    { path: "health", labelKey: "patient:nav.health", icon: HeartPulse },
    { path: "medicines", labelKey: "patient:nav.medicines", icon: Tablets },
    { path: "doctors", labelKey: "patient:nav.doctors", icon: Search },
    { path: "appointments", labelKey: "patient:nav.appointments", icon: CalendarDays },
    { path: "reports", labelKey: "patient:nav.reports", icon: FileText },
    { path: "prescriptions", labelKey: "patient:nav.prescriptions", icon: Pill },
    { path: "family", labelKey: "patient:nav.family", icon: UsersRound },
    { path: "privacy", labelKey: "patient:nav.privacy", icon: ShieldCheck },
    { path: "profile", labelKey: "patient:nav.profile", icon: UserRound },
    { path: "sos", labelKey: "patient:nav.sos", icon: Siren },
];

export const routes = [
    { path: "", element: <Dashboard /> },
    { path: "health", element: <HealthPage /> },
    { path: "medicines", element: <MedicinesPage /> },
    { path: "doctors", element: <DoctorsPage /> },
    { path: "appointments", element: <AppointmentsPage /> },
    { path: "appointments/:appointmentId/consult", element: <ConsultationPage /> },
    { path: "reports", element: <ReportsPage /> },
    { path: "prescriptions", element: <PrescriptionsPage /> },
    { path: "family", element: <FamilyPage /> },
    { path: "family/people/:patientId", element: <CaredPersonPage /> },
    { path: "privacy", element: <PrivacyPage /> },
    { path: "profile", element: <ProfilePage /> },
    { path: "sos", element: <SosPage /> },
].map(({ path, element }) => ({ path, element: <ActingForFrame>{element}</ActingForFrame> }));
