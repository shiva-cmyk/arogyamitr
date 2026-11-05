import { Suspense } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { HeartPulse, LogOut, Siren, UserCog } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useAuth } from "../lib/auth";
import { roleLabel } from "../lib/labels";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { NotificationBell } from "./NotificationBell";
import { Button, Spinner } from "./ui";

// Layout for signed-in users: sidebar (desktop) / bottom bar (mobile),
// top bar with language, notifications, and an always-visible SOS button
// for patients. Nav items carry an i18n `labelKey`.
export const AppShell = ({ base, navItems }) => {
    const { t } = useTranslation("common");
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
            <span>{t(item.labelKey)}</span>
        </NavLink>
    ));

    return (
        <div className="shell">
            <aside className="sidebar" aria-label={t("shell.mainNavigation")}>
                <NavLink to={base} className="brand">
                    <HeartPulse size={24} aria-hidden /> {t("app.name")}
                </NavLink>
                <nav className="stack-sm">{links}</nav>
                <div style={{ marginTop: "auto" }} className="stack-sm">
                    <div className="subtle" style={{ padding: "0 var(--space-3)" }}>
                        {user?.name}
                        <br />
                        {roleLabel(user?.role)}
                    </div>
                    <NavLink
                        to={`${base}/account`}
                        className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
                    >
                        <UserCog size={18} aria-hidden /> {t("shell.account")}
                    </NavLink>
                    <Button variant="ghost" onClick={logout} className="nav-link">
                        <LogOut size={18} aria-hidden /> {t("actions.signOut")}
                    </Button>
                    <NavLink to="/privacy-notice" className="subtle" style={{ padding: "0 var(--space-3)" }}>
                        {t("shell.privacyNotice")}
                    </NavLink>
                </div>
            </aside>

            <div>
                <header className="topbar">
                    <NavLink to={base} className="brand" style={{ padding: 0 }}>
                        <HeartPulse size={22} aria-hidden />
                        <span className="visually-hidden">{t("app.home")}</span>
                    </NavLink>
                    <div className="row topbar-actions">
                        {user?.role === "PATIENT" && (
                            <Button
                                className="sos-button"
                                size="sm"
                                onClick={() => navigate("/patient/sos")}
                                aria-label={t("shell.emergencySos")}
                            >
                                <Siren size={18} aria-hidden /> {t("shell.sos")}
                            </Button>
                        )}
                        <LanguageSwitcher compact />
                        <NotificationBell />
                        {/* The sidebar (and its account link) is hidden on phones. */}
                        <NavLink
                            to={`${base}/account`}
                            className="btn btn-ghost btn-sm mobile-only"
                            aria-label={t("shell.account")}
                        >
                            <UserCog size={18} aria-hidden />
                        </NavLink>
                    </div>
                </header>

                <main className="content" id="main">
                    <Suspense fallback={<Spinner />}>
                        <Outlet />
                    </Suspense>
                </main>
            </div>

            <nav className="mobile-nav" aria-label={t("shell.mainNavigation")}>
                {links}
            </nav>
        </div>
    );
};
