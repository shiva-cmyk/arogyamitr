import { useId, useState } from "react";
import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";

import { LANGUAGES, isSupportedLanguage } from "../i18n";
import { useAuth } from "../lib/auth";

// Language picker for the sign-in pages and the app shell. Each language is
// shown in its own script. Signed in, the choice is saved to the account
// (PUT /auth/preferences) so it follows the user to other devices and to
// notifications/SMS; signed out, it applies to this browser and is saved to
// the account at the next sign-in.
export const LanguageSwitcher = ({ compact = false }) => {
    const { t, i18n } = useTranslation("common");
    const { setLanguage } = useAuth();
    const [failed, setFailed] = useState(false);
    const id = useId();
    const value = isSupportedLanguage(i18n.resolvedLanguage) ? i18n.resolvedLanguage : "en";

    const onChange = async (event) => {
        setFailed(false);
        try {
            await setLanguage(event.target.value);
        } catch {
            setFailed(true);
        }
    };

    return (
        <div className={`language-switcher ${compact ? "language-switcher-compact" : ""}`}>
            <label htmlFor={id} className="row" style={{ gap: 6 }}>
                <Languages size={18} aria-hidden />
                <span className="visually-hidden">{t("language.choose")}</span>
            </label>
            <select id={id} className="select" value={value} onChange={onChange}>
                {LANGUAGES.map((language) => (
                    <option key={language.code} value={language.code} lang={language.code}>
                        {language.label}
                    </option>
                ))}
            </select>
            {failed && (
                <span className="hint" role="status">
                    {t("language.saveFailed")}
                </span>
            )}
        </div>
    );
};
