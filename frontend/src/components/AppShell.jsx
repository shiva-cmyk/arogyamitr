import { Suspense } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { HeartPulse, LogOut, Siren } from "lucide-react";

import { useAuth } from "../lib/auth";
import { NotificationBell } from "./NotificationBell";
import { Button, Spinner } from "./ui";

const ROLE_LABEL = {
    PATIENT: "Patient",
    DOCTOR: "Doctor",
    HOSPITAL: "Hospital",
    ADMIN: "Admin",
    DRIVER: "Ambulance driver",
};

// Layout for signed-in users: sidebar (desktop) / bottom bar (mobile),
// top bar with notifications, and an always-visible SOS button for patients.
export const AppShell = ({ base, navItems }) => {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

    const links = navItems.map((item) => (
        <NavLink
            key={item.path}
            to={item.path ? `${base}/${item.path}` : base}
            end={!item.path}
            className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
        >
            <item.icon size={18} aria-hidden />
            <span>{item.label}</span>
        </NavLink>
    ));

    return (
        <div className="shell">
            <aside className="sidebar" aria-label="Main navigation">
                <NavLink to={base} className="brand">
                    <HeartPulse size={24} aria-hidden /> Arogya Mitra
                </NavLink>
                <nav className="stack-sm">{links}</nav>
                <div style={{ marginTop: "auto" }} className="stack-sm">
                    <div className="subtle" style={{ padding: "0 var(--space-3)" }}>
                        {user?.name}
                        <br />
                        {ROLE_LABEL[user?.role]}
                    </div>
                    <Button variant="ghost" onClick={logout} className="nav-link">
                        <LogOut size={18} aria-hidden /> Sign out
                    </Button>
                </div>
            </aside>

            <div>
                <header className="topbar">
                    <NavLink to={base} className="brand" style={{ padding: 0 }}>
                        <HeartPulse size={22} aria-hidden />
                        <span className="visually-hidden">Arogya Mitra home</span>
                    </NavLink>
                    <div className="row">
                        {user?.role === "PATIENT" && (
                            <Button
                                className="sos-button"
                                size="sm"
                                onClick={() => navigate("/patient/sos")}
                                aria-label="Emergency SOS"
                            >
                                <Siren size={18} aria-hidden /> SOS
                            </Button>
                        )}
                        <NotificationBell />
                    </div>
                </header>

                <main className="content" id="main">
                    <Suspense fallback={<Spinner />}>
                        <Outlet />
                    </Suspense>
                </main>
            </div>

            <nav className="mobile-nav" aria-label="Main navigation">
                {links}
            </nav>
        </div>
    );
};
