import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";

// Languages the web app ships. Each is named in its own script in the
// switcher so a user who can't read English can still find theirs.
export const LANGUAGES = [
    { code: "en", label: "English", locale: "en-IN" },
    { code: "hi", label: "हिन्दी", locale: "hi-IN" },
    { code: "te", label: "తెలుగు", locale: "te-IN" },
];

export const SUPPORTED_LANGUAGES = LANGUAGES.map((language) => language.code);

export const NAMESPACES = [
    "common",
    "auth",
    "patient",
    "care",
    "devices",
    "doctor",
    "consult",
    "hospital",
    "admin",
    "driver",
    "account",
    "emergency",
    "legal",
];

export const LANGUAGE_STORAGE_KEY = "arogya-language";

// English ships in the main bundle (it is also the fallback); Hindi and
// Telugu load on demand as separate chunks.
const english = import.meta.glob("./locales/en/*.json", { eager: true, import: "default" });
const others = import.meta.glob(["./locales/hi/*.json", "./locales/te/*.json"], { import: "default" });

const lazyBackend = {
    type: "backend",
    init() {},
    read(language, namespace, callback) {
        const key = `./locales/${language}/${namespace}.json`;

        if (english[key]) {
            callback(null, english[key]);
            return;
        }

        if (!others[key]) {
            callback(null, {});
            return;
        }

        others[key]().then(
            (resources) => callback(null, resources),
            (error) => callback(error, null)
        );
    },
};

export const isSupportedLanguage = (code) => SUPPORTED_LANGUAGES.includes(code);

// BCP 47 locale for Intl formatters (Indian conventions in every language).
export const localeFor = (code) =>
    LANGUAGES.find((language) => language.code === code)?.locale || "en-IN";

export const currentLanguage = () =>
    isSupportedLanguage(i18n.resolvedLanguage) ? i18n.resolvedLanguage : "en";

i18n.on("languageChanged", (language) => {
    if (typeof document !== "undefined") {
        document.documentElement.lang = isSupportedLanguage(language) ? language : "en";
    }
});

export const i18nReady = i18n
    .use(lazyBackend)
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
        supportedLngs: SUPPORTED_LANGUAGES,
        nonExplicitSupportedLngs: true,
        load: "languageOnly",
        fallbackLng: "en",
        ns: NAMESPACES,
        defaultNS: "common",
        fallbackNS: "common",
        interpolation: { escapeValue: false },
        detection: {
            order: ["localStorage", "navigator"],
            lookupLocalStorage: LANGUAGE_STORAGE_KEY,
            caches: ["localStorage"],
        },
        react: { useSuspense: false },
        returnNull: false,
    });

export default i18n;
