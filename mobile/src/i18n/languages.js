// Languages the app ships, kept in step with frontend/src/i18n.js. Each is
// named in its own script in the switcher so a patient who can't read
// English can still find theirs.
export const LANGUAGES = [
    { code: "en", label: "English", locale: "en-IN" },
    { code: "hi", label: "हिन्दी", locale: "hi-IN" },
    { code: "te", label: "తెలుగు", locale: "te-IN" },
];

export const SUPPORTED_LANGUAGES = LANGUAGES.map((language) => language.code);
export const DEFAULT_LANGUAGE = "en";

export const NAMESPACES = ["common", "auth", "sos", "home", "health", "care", "settings"];

// "hi-IN", "te_IN", "HI" -> "hi"; anything we don't ship -> null.
export const normalizeLanguage = (code) => {
    if (typeof code !== "string" || !code) return null;
    const base = code.split(/[-_]/)[0].toLowerCase();
    return SUPPORTED_LANGUAGES.includes(base) ? base : null;
};

// BCP 47 locale for Intl formatters (Indian conventions in every language).
export const localeFor = (code) =>
    LANGUAGES.find((language) => language.code === normalizeLanguage(code))?.locale || "en-IN";

// First language: the patient's saved choice, else the phone's language if
// we ship it (Hindi / Telugu / English), else English. The account's server
// preference is applied after sign-in (see languageSync.js).
export const resolveInitialLanguage = ({ saved, deviceLocales = [] } = {}) => {
    const fromSaved = normalizeLanguage(saved);
    if (fromSaved) return fromSaved;

    for (const locale of deviceLocales) {
        const fromDevice = normalizeLanguage(locale?.languageCode || locale?.languageTag || locale);
        if (fromDevice) return fromDevice;
    }

    return DEFAULT_LANGUAGE;
};
