import { Link } from "react-router-dom";
import { Activity, ShieldCheck, Siren } from "lucide-react";
import { useTranslation } from "react-i18next";

import { BrandMark, PulseLine } from "../../components/Brand";
import { LanguageSwitcher } from "../../components/LanguageSwitcher";
import { ThemeToggle } from "../../components/ThemeToggle";

const POINTS = [
    { key: "watch", icon: Activity },
    { key: "sos", icon: Siren },
    { key: "privacy", icon: ShieldCheck },
];

// Layout shared by the signed-out pages (sign in, register, password
// reset): the brand panel beside the form, with the language and theme
// controls and the privacy notice link every public page carries.
export const AuthLayout = ({ title, subtitle, children }) => {
    const { t } = useTranslation("auth");

    return (
        <div className="auth-page">
            <aside className="hero auth-hero">
                <PulseLine />
                <div className="brand">
                    <BrandMark size={36} /> {t("common:app.name")}
                </div>
                <div className="stack">
                    <h2>{t("hero.title")}</h2>
                    <p>{t("hero.subtitle")}</p>
                </div>
                <ul className="auth-points">
                    {POINTS.map(({ key, icon: Icon }) => (
                        <li key={key}>
                            <span className="point-icon">
                                <Icon size={20} aria-hidden />
                            </span>
                            <span>
                                <strong>{t(`hero.points.${key}.title`)}</strong>
                                <br />
                                <span style={{ opacity: 0.86 }}>{t(`hero.points.${key}.body`)}</span>
                            </span>
                        </li>
                    ))}
                </ul>
            </aside>

            <main className="auth-form">
                <div className="stack" style={{ width: "min(440px, 100%)" }}>
                    <div className="row-between" style={{ gap: "var(--space-2)" }}>
                        <LanguageSwitcher />
                        <ThemeToggle />
                    </div>
                    <div className="card stack">
                        <div className="stack-sm">
                            <h1>{title}</h1>
                            {subtitle && <p className="muted">{subtitle}</p>}
                        </div>
                        {children}
                    </div>
                    <footer className="subtle" style={{ textAlign: "center" }}>
                        <Link to="/privacy-notice">{t("common:shell.privacyNotice")}</Link>
                    </footer>
                </div>
            </main>
        </div>
    );
};
