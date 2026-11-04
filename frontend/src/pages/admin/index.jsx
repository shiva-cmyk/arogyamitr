import { Building2, Stethoscope } from "lucide-react";

import { lazyPage } from "../../lib/lazyPage";

const DoctorsPage = lazyPage(() => import("./AdminPages"), "DoctorsPage");
const HospitalsPage = lazyPage(() => import("./AdminPages"), "HospitalsPage");

export const nav = [
    { path: "", label: "Hospitals", icon: Building2 },
    { path: "doctors", label: "Doctors", icon: Stethoscope },
];

export const routes = [
    { path: "", element: <HospitalsPage /> },
    { path: "doctors", element: <DoctorsPage /> },
];
