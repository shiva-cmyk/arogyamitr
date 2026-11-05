import { Building2, Stethoscope } from "lucide-react";

import { lazyPage } from "../../lib/lazyPage";

const DoctorsPage = lazyPage(() => import("./AdminPages"), "DoctorsPage");
const HospitalsPage = lazyPage(() => import("./AdminPages"), "HospitalsPage");

// Labels are translation keys; the AppShell renders t(item.labelKey).
export const nav = [
    { path: "", labelKey: "admin:nav.hospitals", icon: Building2 },
    { path: "doctors", labelKey: "admin:nav.doctors", icon: Stethoscope },
];

export const routes = [
    { path: "", element: <HospitalsPage /> },
    { path: "doctors", element: <DoctorsPage /> },
];
