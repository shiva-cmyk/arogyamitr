import { BellRing, CalendarDays, ClipboardList, LayoutDashboard, UserCog, Users } from "lucide-react";

import { lazyPage } from "../../lib/lazyPage";

import "./doctor.css";
const Dashboard = lazyPage(() => import("./Dashboard"), "Dashboard");
const AppointmentsPage = lazyPage(() => import("./AppointmentsPage"), "AppointmentsPage");
const NewPrescriptionPage = lazyPage(() => import("./PrescriptionFormPage"), "NewPrescriptionPage");
const PrescriptionsPage = lazyPage(() => import("./PrescriptionsPage"), "PrescriptionsPage");
const PatientsPage = lazyPage(() => import("./PatientsPage"), "PatientsPage");
const PatientRecordPage = lazyPage(() => import("./PatientRecordPage"), "PatientRecordPage");
const AlertsPage = lazyPage(() => import("./AlertsPage"), "AlertsPage");
const ProfilePage = lazyPage(() => import("./ProfilePage"), "ProfilePage");
const ConsultationPage = lazyPage(() => import("./ConsultationPage"), "ConsultationPage");

export const nav = [
    { path: "", label: "Today", icon: LayoutDashboard },
    { path: "appointments", label: "Appointments", icon: CalendarDays },
    { path: "prescriptions", label: "Prescriptions", icon: ClipboardList },
    { path: "patients", label: "My patients", icon: Users },
    { path: "alerts", label: "Vital alerts", icon: BellRing },
    { path: "profile", label: "Profile", icon: UserCog },
];

export const routes = [
    { path: "", element: <Dashboard /> },
    { path: "appointments", element: <AppointmentsPage /> },
    { path: "appointments/:appointmentId/consult", element: <ConsultationPage /> },
    { path: "prescriptions", element: <PrescriptionsPage /> },
    { path: "prescriptions/new", element: <NewPrescriptionPage /> },
    { path: "patients", element: <PatientsPage /> },
    { path: "patients/:patientId", element: <PatientRecordPage /> },
    { path: "alerts", element: <AlertsPage /> },
    { path: "profile", element: <ProfilePage /> },
];
