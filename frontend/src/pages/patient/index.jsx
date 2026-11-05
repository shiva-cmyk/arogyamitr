import {
    CalendarDays,
    FileText,
    HeartPulse,
    House,
    Pill,
    Search,
    ShieldCheck,
    Siren,
    UserRound,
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
const SosPage = lazyPage(() => import("./emergency/SosPage"), "SosPage");
const ConsultationPage = lazyPage(() => import("./ConsultationPage"), "ConsultationPage");

export const nav = [
    { path: "", label: "Home", icon: House },
    { path: "health", label: "My health", icon: HeartPulse },
    { path: "doctors", label: "Find a doctor", icon: Search },
    { path: "appointments", label: "Appointments", icon: CalendarDays },
    { path: "reports", label: "Reports", icon: FileText },
    { path: "prescriptions", label: "Prescriptions", icon: Pill },
    { path: "privacy", label: "Privacy & sharing", icon: ShieldCheck },
    { path: "profile", label: "Profile", icon: UserRound },
    { path: "sos", label: "SOS", icon: Siren },
];

export const routes = [
    { path: "", element: <Dashboard /> },
    { path: "health", element: <HealthPage /> },
    { path: "doctors", element: <DoctorsPage /> },
    { path: "appointments", element: <AppointmentsPage /> },
    { path: "appointments/:appointmentId/consult", element: <ConsultationPage /> },
    { path: "reports", element: <ReportsPage /> },
    { path: "prescriptions", element: <PrescriptionsPage /> },
    { path: "privacy", element: <PrivacyPage /> },
    { path: "profile", element: <ProfilePage /> },
    { path: "sos", element: <SosPage /> },
];
