import { Ambulance, Building2, CalendarDays, Siren, Stethoscope } from "lucide-react";

import { lazyPage } from "../../lib/lazyPage";

const AmbulancesPage = lazyPage(() => import("./AmbulancesPage"), "AmbulancesPage");
const AppointmentsPage = lazyPage(() => import("./AppointmentsPage"), "AppointmentsPage");
const DoctorsPage = lazyPage(() => import("./DoctorsPage"), "DoctorsPage");
const EmergencyConsole = lazyPage(() => import("./EmergencyConsole"), "EmergencyConsole");
const ProfilePage = lazyPage(() => import("./ProfilePage"), "ProfilePage");

export const nav = [
    { path: "", labelKey: "hospital:nav.emergencies", icon: Siren },
    { path: "ambulances", labelKey: "hospital:nav.ambulances", icon: Ambulance },
    { path: "appointments", labelKey: "hospital:nav.appointments", icon: CalendarDays },
    { path: "doctors", labelKey: "hospital:nav.doctors", icon: Stethoscope },
    { path: "profile", labelKey: "hospital:nav.profile", icon: Building2 },
];

export const routes = [
    { path: "", element: <EmergencyConsole /> },
    { path: "ambulances", element: <AmbulancesPage /> },
    { path: "appointments", element: <AppointmentsPage /> },
    { path: "doctors", element: <DoctorsPage /> },
    { path: "profile", element: <ProfilePage /> },
];
