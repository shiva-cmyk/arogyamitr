// i18n set-up: English, Hindi and Telugu, wording kept in step with the
// web app (frontend/src/locales). Initialised synchronously with the
// phone's language so the very first render (including SOS) is translated;
// the saved choice and the account's preference are applied right after
// (see languageSync.js and appLanguage.js).
import i18n from "i18next";
import { getLocales } from "expo-localization";
import { initReactI18next } from "react-i18next";

import { resources } from "../locales";
import {
    DEFAULT_LANGUAGE,
    localeFor,
    NAMESPACES,
    normalizeLanguage,
    resolveInitialLanguage,
    SUPPORTED_LANGUAGES,
} from "./languages";
import { installPluralRules } from "./pluralRules";

installPluralRules();

export const deviceLocales = () => {
    try {
        return getLocales() || [];
    } catch {
        return [];
    }
};

i18n.use(initReactI18next).init({
    resources,
    lng: resolveInitialLanguage({ deviceLocales: deviceLocales() }),
    fallbackLng: DEFAULT_LANGUAGE,
    supportedLngs: SUPPORTED_LANGUAGES,
    nonExplicitSupportedLngs: true,
    load: "languageOnly",
    ns: NAMESPACES,
    defaultNS: "common",
    fallbackNS: "common",
    interpolation: { escapeValue: false },
    returnNull: false,
    initAsync: false,
    react: { useSuspense: false },
});

export const currentLanguage = () => normalizeLanguage(i18n.resolvedLanguage || i18n.language) || DEFAULT_LANGUAGE;

// Locale for Intl formatters: en-IN / hi-IN / te-IN with Latin digits and
// Indian grouping (12,34,567).
export const activeLocale = () => localeFor(currentLanguage());

export { LANGUAGES, SUPPORTED_LANGUAGES } from "./languages";
export default i18n;
