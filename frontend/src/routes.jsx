import { AppShell } from "./components/AppShell";
import { Home, NotFound, RequireRole } from "./components/routing";
import { LoginPage, RegisterPage } from "./pages/auth/AuthPages";
import { ForgotPasswordPage, ResetPasswordPage } from "./pages/auth/PasswordResetPages";
import { PrivacyNoticePage } from "./pages/legal/PrivacyNoticePage";
import { lazyPage } from "./lib/lazyPage";
import * as patient from "./pages/patient";
import * as doctor from "./pages/doctor";
import * as hospital from "./pages/hospital";
import * as admin from "./pages/admin";
import * as driver from "./pages/driver";

const AccountPage = lazyPage(() => import("./pages/account/AccountPage"), "AccountPage");

// Each role area's index exports `nav` ({ path, label, icon }) and `routes`
// ({ path, element }); paths are relative to the area's base. Page
// components live in their own files so fast refresh keeps working.
const AREAS = [
    { role: "PATIENT", base: "/patient", module: patient },
    { role: "DOCTOR", base: "/doctor", module: doctor },
    { role: "HOSPITAL", base: "/hospital", module: hospital },
    { role: "ADMIN", base: "/admin", module: admin },
    { role: "DRIVER", base: "/driver", module: driver },
];

export const routes = [
    { path: "/", element: <Home /> },
    { path: "/login", element: <LoginPage /> },
    { path: "/register", element: <RegisterPage /> },
    { path: "/forgot-password", element: <ForgotPasswordPage /> },
    { path: "/reset-password", element: <ResetPasswordPage /> },
    { path: "/privacy-notice", element: <PrivacyNoticePage /> },
    ...AREAS.map(({ role, base, module }) => ({
        path: base,
        element: <RequireRole role={role} />,
        children: [
            {
                element: <AppShell base={base} navItems={module.nav} />,
                children: [
                    ...module.routes,
                    // Account & security, shared by every role.
                    { path: "account", element: <AccountPage /> },
                ].map(({ path, element }) =>
                    path ? { path, element } : { index: true, element }
                ),
            },
        ],
    })),
    { path: "*", element: <NotFound /> },
];
