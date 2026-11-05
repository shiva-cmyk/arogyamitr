// Server-side translations for texts people receive: notifications (in-app
// and push) and SMS. Each text is rendered once, in the RECIPIENT's
// preferred language (User.preferredLanguage), when it is sent.
//
//   t("hi", "appointment.confirmed.title")
//   t("te", "medication.reminder.title", { medicine: "Metformin" })
//   t("hi", "caregiver.missedDoses.title", { name, count: 3 })   // _one/_other
//
// Catalogues are flat JSON files keyed by dotted ids. Lookups fall back to
// English, then to the key itself, so a missing translation never breaks a
// send. Data values (names of doctors, medicines, hospitals) are passed as
// params and never translated.
const en = require("./en.json");
const hi = require("./hi.json");
const te = require("./te.json");

const CATALOGUES = { en, hi, te };
const SUPPORTED_LANGUAGES = Object.freeze(["en", "hi", "te"]);
const DEFAULT_LANGUAGE = "en";

// Dates and times are shown in India time, in the reader's locale.
const LOCALES = { en: "en-IN", hi: "hi-IN", te: "te-IN" };
const TIME_ZONE = "Asia/Kolkata";

const isSupported = (lang) => SUPPORTED_LANGUAGES.includes(lang);

const normalizeLanguage = (lang) => (isSupported(lang) ? lang : DEFAULT_LANGUAGE);

const formatDateTime = (date, lang) => {
    const value = date instanceof Date ? date : new Date(date);

    if (Number.isNaN(value.getTime())) return "";

    return value.toLocaleString(LOCALES[normalizeLanguage(lang)], {
        timeZone: TIME_ZONE,
        dateStyle: "medium",
        timeStyle: "short",
    });
};

const formatDate = (date, lang) => {
    const value = date instanceof Date ? date : new Date(date);

    if (Number.isNaN(value.getTime())) return "";

    return value.toLocaleDateString(LOCALES[normalizeLanguage(lang)], {
        timeZone: TIME_ZONE,
        dateStyle: "medium",
    });
};

// A message to be rendered later, in a language not known yet (notify()
// resolves the recipient first). Params may themselves be messages.
const msg = (key, params) => ({ key, params });

// A param shown as a date without the time ("5 Nov 2026").
const dateOnly = (date) => ({ dateOnly: date instanceof Date ? date : new Date(date) });

const isMessage = (value) =>
    Boolean(value) && typeof value === "object" && typeof value.key === "string" && !(value instanceof Date);

const pluralKey = (lang, key, count) => {
    const catalogue = CATALOGUES[lang];
    let category;

    try {
        category = new Intl.PluralRules(LOCALES[lang]).select(count);
    } catch {
        category = count === 1 ? "one" : "other";
    }

    for (const candidate of [`${key}_${category}`, `${key}_other`]) {
        if (catalogue[candidate] !== undefined || en[candidate] !== undefined) {
            return candidate;
        }
    }

    return key;
};

const lookup = (lang, key) => {
    if (typeof CATALOGUES[lang][key] === "string") return CATALOGUES[lang][key];
    if (typeof en[key] === "string") return en[key];
    return null;
};

const t = (lang, key, params = {}) => {
    const language = normalizeLanguage(lang);
    const safeParams = params || {};
    const resolvedKey =
        typeof safeParams.count === "number" ? pluralKey(language, key, safeParams.count) : key;
    const template = lookup(language, resolvedKey) ?? lookup(language, key);

    if (template === null) return key;

    return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name) => {
        const value = safeParams[name];

        if (value === undefined || value === null) return "";
        if (value instanceof Date) return formatDateTime(value, language);
        if (value && value.dateOnly instanceof Date) return formatDate(value.dateOnly, language);
        if (isMessage(value)) return t(language, value.key, value.params);
        return String(value);
    });
};

// Renders a notification/SMS field: a plain string is used as is (already
// final, e.g. a doctor's note); a msg() descriptor is translated.
const render = (lang, value) => {
    if (value === undefined || value === null) return value;
    if (isMessage(value)) return t(lang, value.key, value.params);
    return value;
};

// ---------- Whose language? ----------

const User = () => require("../modules/auth/auth.model"); // lazy: avoids a require cycle

const idOf = (value) => (value && typeof value === "object" && value._id ? value._id : value);

// Accepts a user document (with or without preferredLanguage loaded) or a
// user id. Unknown users and failures fall back to English.
const languageFor = async (userOrId) => {
    if (!userOrId) return DEFAULT_LANGUAGE;

    // Loaded on the object already (a lean doc or a full document); a
    // document without the field selected falls through to a lookup.
    if (typeof userOrId === "object" && typeof userOrId.preferredLanguage === "string") {
        return normalizeLanguage(userOrId.preferredLanguage);
    }

    try {
        const user = await User().findById(idOf(userOrId)).select("preferredLanguage").lean();
        return normalizeLanguage(user?.preferredLanguage);
    } catch {
        return DEFAULT_LANGUAGE;
    }
};

// One query for many recipients: Map(userId string -> language).
const languagesFor = async (userIds = []) => {
    const ids = [...new Set(userIds.filter(Boolean).map((id) => String(idOf(id))))];
    const languages = new Map(ids.map((id) => [id, DEFAULT_LANGUAGE]));

    if (ids.length === 0) return languages;

    try {
        const users = await User().find({ _id: { $in: ids } }).select("preferredLanguage").lean();
        for (const user of users) {
            languages.set(String(user._id), normalizeLanguage(user.preferredLanguage));
        }
    } catch {
        // English for everyone rather than no message at all.
    }

    return languages;
};

// The language for texts about a patient sent to people who are not users
// (e.g. SMS to an emergency contact): the patient's own, or for a dependant
// (who cannot sign in) the guardian's.
const languageForPatient = async (patient) => {
    if (!patient) return DEFAULT_LANGUAGE;
    if (patient.managedBy) return languageFor(patient.managedBy);
    return languageFor(patient.userId);
};

module.exports = {
    SUPPORTED_LANGUAGES,
    DEFAULT_LANGUAGE,
    CATALOGUES,
    isSupported,
    normalizeLanguage,
    formatDateTime,
    formatDate,
    msg,
    dateOnly,
    isMessage,
    t,
    render,
    languageFor,
    languagesFor,
    languageForPatient,
};
