import { Suspense, useCallback, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { LogOut, Search, Siren, UserCog } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useAuth } from "../lib/auth";
import { roleLabel } from "../lib/labels";
import { usePaletteShortcut } from "../lib/usePaletteShortcut";
import { Avatar, BrandMark } from "./Brand";
import { CommandPalette } from "./CommandPalette";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { NotificationBell } from "./NotificationBell";
import { ThemeToggle } from "./ThemeToggle";
import { TopProgress } from "./TopProgress";
import { Button, Spinner } from "./ui";

// Layout for signed-in users: sidebar (desktop) / bottom bar (mobile), and a
// top bar with quick search, theme, language, notifications, and an
// always-visible SOS button for patients. Nav items carry an i18n `labelKey`.
export const AppShell = ({ base, navItems }) => {
    const { t } = useTranslation("common");
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const [paletteOpen, setPaletteOpen] = useState(false);

    usePaletteShortcut(useCallback(() => setPaletteOpen(true), []));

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
            <TopProgress />
            <aside className="sidebar" aria-label={t("shell.mainNavigation")}>
                <NavLink to={base} className="brand">
                    <BrandMark size={30} /> {t("app.name")}
                </NavLink>
                <nav className="stack-sm">{links}</nav>
                <div style={{ marginTop: "auto" }} className="stack-sm">
                    <div className="row" style={{ padding: "0 var(--space-2)", flexWrap: "nowrap" }}>
                        <Avatar name={user?.name} />
                        <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {user?.name}
                            </div>
                            <div className="subtle">{roleLabel(user?.role)}</div>
                        </div>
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
                    <div className="row" style={{ flexWrap: "nowrap", minWidth: 0 }}>
                        <NavLink to={base} className="brand mobile-only" style={{ padding: 0 }}>
                            <BrandMark size={30} />
                            <span className="visually-hidden">{t("app.home")}</span>
                        </NavLink>
                        <button
                            type="button"
                            className="search-trigger desktop-only"
                            onClick={() => setPaletteOpen(true)}
                            aria-keyshortcuts="Control+K Meta+K"
                        >
                            <Search size={16} aria-hidden />
                            <span>{t("palette.trigger")}</span>
                            <span className="kbd" aria-hidden>{t("palette.shortcut")}</span>
                        </button>
                    </div>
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
                        <ThemeToggle />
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

            <CommandPalette
                base={base}
                navItems={navItems}
                open={paletteOpen}
                onClose={() => setPaletteOpen(false)}
            />
        </div>
    );
};
