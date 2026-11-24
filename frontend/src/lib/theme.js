import { useSyncExternalStore } from "react";

// Theme preference: "light", "dark" or "system" (follow the device).
// public/theme-init.js applies it before first paint; this module changes
// it afterwards. The resolved theme lives on <html data-theme>, which is
// what every colour token in index.css keys off.
const STORAGE_KEY = "arogya-theme";
export const THEME_PREFERENCES = ["light", "dark", "system"];

const media = window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set();

const readPreference = () => {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        return THEME_PREFERENCES.includes(saved) ? saved : "system";
    } catch {
        return "system";
    }
};

let preference = readPreference();

const resolve = (pref) => (pref === "system" ? (media.matches ? "dark" : "light") : pref);

const apply = () => {
    const root = document.documentElement;
    const theme = resolve(preference);

    root.dataset.theme = theme;
    root.dataset.themePref = preference;
    document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", theme === "dark" ? "#0a0f1e" : "#f7f5f0");
    listeners.forEach((listener) => listener());
};

// Changes the theme. When `origin` (a click event or element) is given and
// the browser supports view transitions, the new theme spreads out in a
// circle from that point; otherwise it switches instantly.
export const setThemePreference = (next, origin) => {
    if (!THEME_PREFERENCES.includes(next)) return;

    const commit = () => {
        preference = next;
        try {
            localStorage.setItem(STORAGE_KEY, next);
        } catch {
            // Private mode: the choice still applies for this visit.
        }
        apply();
    };

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const changesLook = resolve(next) !== document.documentElement.dataset.theme;

    if (!document.startViewTransition || reducedMotion || !changesLook) {
        commit();
        return;
    }

    const rect = origin?.currentTarget?.getBoundingClientRect?.() || origin?.getBoundingClientRect?.();
    const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const y = rect ? rect.top + rect.height / 2 : 0;
    const root = document.documentElement;

    root.style.setProperty("--theme-x", `${x}px`);
    root.style.setProperty("--theme-y", `${y}px`);
    root.dataset.themeSwitching = "true";
    document.startViewTransition(commit).finished.finally(() => {
        delete root.dataset.themeSwitching;
    });
};

// Follow the device while the preference is "system".
media.addEventListener("change", () => preference === "system" && apply());

// Another tab changed the theme.
window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) {
        preference = readPreference();
        apply();
    }
});

const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

// { preference: "light" | "dark" | "system", theme: "light" | "dark" }
export const useTheme = () => {
    const pref = useSyncExternalStore(subscribe, () => preference);
    const theme = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme || "light");

    return { preference: pref, theme };
};
