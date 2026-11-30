import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Languages, LogOut, Monitor, Moon, Search, Siren, Sun, UserCog } from "lucide-react";
import { useTranslation } from "react-i18next";

import { LANGUAGES } from "../i18n";
import { useAuth } from "../lib/auth";
import { setThemePreference } from "../lib/theme";

// Quick search (Ctrl+K / Cmd+K): jump to any page of the signed-in area or
// run a common action (theme, language, SOS, sign out) from the keyboard.
export const CommandPalette = ({ base, navItems, open, onClose }) => {
    const { t } = useTranslation("common");
    const { user, logout, setLanguage } = useAuth();
    const navigate = useNavigate();
    const [query, setQuery] = useState("");
    const [active, setActive] = useState(0);
    const inputRef = useRef(null);
    const listId = useId();

    const commands = useMemo(() => {
        const pages = navItems.map((item) => ({
            id: `page:${item.path}`,
            group: t("palette.pages"),
            label: t(item.labelKey),
            icon: item.icon,
            run: () => navigate(item.path ? `${base}/${item.path}` : base),
        }));

        const actions = [
            user?.role === "PATIENT" && {
                id: "sos",
                label: t("shell.emergencySos"),
                icon: Siren,
                run: () => navigate("/patient/sos"),
            },
            { id: "account", label: t("shell.account"), icon: UserCog, run: () => navigate(`${base}/account`) },
            { id: "theme:light", label: t("theme.switchTo.light"), icon: Sun, run: () => setThemePreference("light") },
            { id: "theme:dark", label: t("theme.switchTo.dark"), icon: Moon, run: () => setThemePreference("dark") },
            { id: "theme:system", label: t("theme.switchTo.system"), icon: Monitor, run: () => setThemePreference("system") },
            ...LANGUAGES.map((language) => ({
                id: `lang:${language.code}`,
                label: `${t("language.label")}: ${language.label}`,
                icon: Languages,
                run: () => setLanguage(language.code).catch(() => {}),
            })),
            { id: "signout", label: t("actions.signOut"), icon: LogOut, run: logout },
        ]
            .filter(Boolean)
            .map((command) => ({ ...command, group: t("palette.actions") }));

        return [...pages, ...actions];
    }, [base, navItems, navigate, t, user?.role, logout, setLanguage]);

    const results = useMemo(() => {
        const needle = query.trim().toLocaleLowerCase();
        return needle ? commands.filter((c) => c.label.toLocaleLowerCase().includes(needle)) : commands;
    }, [commands, query]);

    useEffect(() => {
        if (!open) return undefined;

        const previous = document.activeElement;
        inputRef.current?.focus();
        return () => previous?.focus?.();
    }, [open]);

    if (!open) return null;

    const close = () => {
        setQuery("");
        setActive(0);
        onClose();
    };

    const run = (command) => {
        close();
        command?.run();
    };

    const onKeyDown = (event) => {
        if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((index) => Math.min(index + 1, results.length - 1));
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((index) => Math.max(index - 1, 0));
        } else if (event.key === "Enter") {
            event.preventDefault();
            run(results[active]);
        } else if (event.key === "Escape") {
            close();
        }
    };

    return (
        <div
            className="modal-backdrop palette-backdrop"
            onMouseDown={(event) => event.target === event.currentTarget && close()}
        >
            <div className="palette" role="dialog" aria-modal="true" aria-label={t("palette.title")}>
                <div className="palette-input">
                    <Search size={20} aria-hidden />
                    <input
                        ref={inputRef}
                        role="combobox"
                        aria-expanded="true"
                        aria-controls={listId}
                        aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
                        aria-label={t("palette.title")}
                        placeholder={t("palette.placeholder")}
                        value={query}
                        onChange={(event) => {
                            setQuery(event.target.value);
                            setActive(0);
                        }}
                        onKeyDown={onKeyDown}
                    />
                    <span className="kbd">{t("palette.escKey")}</span>
                </div>

                <ul className="palette-list" id={listId} role="listbox">
                    {results.length === 0 && <li className="empty">{t("palette.empty")}</li>}
                    {results.map((command, index) => {
                        const Icon = command.icon;
                        const firstOfGroup = index === 0 || results[index - 1].group !== command.group;
                        return (
                            <li key={command.id} role="presentation">
                                {firstOfGroup && <div className="palette-group">{command.group}</div>}
                                <div
                                    id={`${listId}-${index}`}
                                    role="option"
                                    aria-selected={index === active}
                                    className="palette-item"
                                    onMouseEnter={() => setActive(index)}
                                    onClick={() => run(command)}
                                >
                                    <Icon size={18} aria-hidden />
                                    <span>{command.label}</span>
                                </div>
                            </li>
                        );
                    })}
                </ul>

                <div className="palette-foot" aria-hidden>
                    <span>{t("palette.hintMove")}</span>
                    <span>{t("palette.hintOpen")}</span>
                </div>
            </div>
        </div>
    );
};
