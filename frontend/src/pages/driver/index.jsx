import { Ambulance } from "lucide-react";

import { lazyPage } from "../../lib/lazyPage";

const DriverJobPage = lazyPage(() => import("./DriverJobPage"), "DriverJobPage");

export const nav = [{ path: "", labelKey: "driver:nav.job", icon: Ambulance }];

export const routes = [{ path: "", element: <DriverJobPage /> }];
