import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";

import { THEME_PREFERENCES, setThemePreference, useTheme } from "../lib/theme";

const ICONS = { light: Sun, dark: Moon, system: Monitor };

// Round button for the top bar: flips between light and dark. The new theme
// spreads out from the button (see lib/theme.js).
export const ThemeToggle = ({ className = "" }) => {
    const { t } = useTranslation("common");
    const { theme } = useTheme();
    const next = theme === "dark" ? "light" : "dark";
    const Icon = theme === "dark" ? Sun : Moon;

    return (
        <button
            type="button"
            className={`icon-btn ${className}`}
            onClick={(event) => setThemePreference(next, event)}
            aria-label={t(`theme.switchTo.${next}`)}
            title={t(`theme.switchTo.${next}`)}
        >
            <Icon size={18} aria-hidden />
        </button>
    );
};

// Light / dark / system choice, for the account and sign-in pages.
export const ThemePicker = () => {
    const { t } = useTranslation("common");
    const { preference } = useTheme();

    return (
        <div className="segmented" role="group" aria-label={t("theme.label")}>
            {THEME_PREFERENCES.map((option) => {
                const Icon = ICONS[option];
                return (
                    <button
                        key={option}
                        type="button"
                        aria-pressed={preference === option}
                        onClick={(event) => setThemePreference(option, event)}
                    >
                        <Icon size={16} aria-hidden /> {t(`theme.option.${option}`)}
                    </button>
                );
            })}
        </div>
    );
};
