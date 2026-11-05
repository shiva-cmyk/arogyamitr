// i18next picks "_one" / "_other" keys with Intl.PluralRules. Hermes may
// not ship it, so install a tiny cardinal-only fallback for the languages
// we use (CLDR rules):
//   en: one when the number is exactly 1 (integer)
//   hi: one for 0 and 1 (and decimals below 1)
//   te: one for 1
const CARDINAL = {
    en: (n) => (n === 1 ? "one" : "other"),
    hi: (n) => (n >= 0 && n <= 1 ? "one" : "other"),
    te: (n) => (n === 1 ? "one" : "other"),
};

class FallbackPluralRules {
    constructor(locales, options = {}) {
        const first = Array.isArray(locales) ? locales[0] : locales;
        this.language = String(first || "en").split(/[-_]/)[0].toLowerCase();
        this.type = options.type || "cardinal";
    }

    select(value) {
        const n = Math.abs(Number(value));
        if (this.type !== "cardinal" || !Number.isFinite(n)) return "other";
        return (CARDINAL[this.language] || CARDINAL.en)(n);
    }

    resolvedOptions() {
        return {
            locale: this.language,
            type: this.type,
            pluralCategories: this.type === "cardinal" ? ["one", "other"] : ["other"],
        };
    }

    static supportedLocalesOf(locales) {
        return [].concat(locales || []);
    }
}

export const installPluralRules = (target = globalThis) => {
    if (typeof target.Intl === "undefined") target.Intl = {};
    if (typeof target.Intl.PluralRules === "function") return false;
    target.Intl.PluralRules = FallbackPluralRules;
    return true;
};

export { FallbackPluralRules };
