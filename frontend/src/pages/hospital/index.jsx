import { Ambulance, Building2, CalendarDays, Siren, Stethoscope } from "lucide-react";

import { lazyPage } from "../../lib/lazyPage";

const AmbulancesPage = lazyPage(() => import("./AmbulancesPage"), "AmbulancesPage");
const AppointmentsPage = lazyPage(() => import("./AppointmentsPage"), "AppointmentsPage");
const DoctorsPage = lazyPage(() => import("./DoctorsPage"), "DoctorsPage");
const EmergencyConsole = lazyPage(() => import("./EmergencyConsole"), "EmergencyConsole");
const ProfilePage = lazyPage(() => import("./ProfilePage"), "ProfilePage");

export const nav = [
    { path: "", label: "Emergencies", icon: Siren },
    { path: "ambulances", label: "Ambulances", icon: Ambulance },
    { path: "appointments", label: "Appointments", icon: CalendarDays },
    { path: "doctors", label: "Doctors", icon: Stethoscope },
    { path: "profile", label: "Profile", icon: Building2 },
];

export const routes = [
    { path: "", element: <EmergencyConsole /> },
    { path: "ambulances", element: <AmbulancesPage /> },
    { path: "appointments", element: <AppointmentsPage /> },
    { path: "doctors", element: <DoctorsPage /> },
    { path: "profile", element: <ProfilePage /> },
];
