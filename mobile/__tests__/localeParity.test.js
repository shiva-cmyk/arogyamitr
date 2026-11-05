// Every language must have the same keys (plural-suffix aware) and the same
// {{placeholders}}, so no screen falls back to English or drops a value.
const fs = require("fs");
const path = require("path");

const LOCALES_DIR = path.join(__dirname, "..", "src", "locales");
const LANGUAGES = ["en", "hi", "te"];
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

const flatten = (object, prefix = "", out = {}) => {
    Object.entries(object).forEach(([key, value]) => {
        const full = prefix ? `${prefix}.${key}` : key;
        if (value && typeof value === "object") flatten(value, full, out);
        else out[full] = value;
    });
    return out;
};

const placeholders = (text) => [...String(text).matchAll(/{{\s*([\w.]+)\s*(?:,[^}]*)?}}/g)].map((m) => m[1]);

// { baseKey: { forms: Set<suffix|"">, placeholders: Set } }
const describeNamespace = (language, namespace) => {
    const flat = flatten(readJson(path.join(LOCALES_DIR, language, `${namespace}.json`)));
    const result = {};
    Object.entries(flat).forEach(([key, value]) => {
        const match = key.match(PLURAL_SUFFIX);
        const base = match ? key.slice(0, -match[0].length) : key;
        result[base] ||= { forms: new Set(), placeholders: new Set(), values: [] };
        result[base].forms.add(match ? match[1] : "");
        placeholders(value).forEach((name) => result[base].placeholders.add(name));
        result[base].values.push(value);
    });
    return result;
};

const namespaces = fs
    .readdirSync(path.join(LOCALES_DIR, "en"))
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.replace(/\.json$/, ""));

const sorted = (set) => [...set].sort();

describe("locale files", () => {
    it("ship the same namespaces in every language", () => {
        LANGUAGES.forEach((language) => {
            const files = fs.readdirSync(path.join(LOCALES_DIR, language)).filter((file) => file.endsWith(".json"));
            expect(files.map((file) => file.replace(/\.json$/, "")).sort()).toEqual([...namespaces].sort());
        });
    });

    it("are registered in src/locales/index.js and src/i18n/languages.js", () => {
        const { resources } = require("../src/locales");
        const { NAMESPACES, SUPPORTED_LANGUAGES } = require("../src/i18n/languages");
        expect(SUPPORTED_LANGUAGES).toEqual(LANGUAGES);
        expect([...NAMESPACES].sort()).toEqual([...namespaces].sort());
        LANGUAGES.forEach((language) => expect(Object.keys(resources[language]).sort()).toEqual([...namespaces].sort()));
    });

    describe.each(namespaces)("%s", (namespace) => {
        const english = describeNamespace("en", namespace);

        it.each(LANGUAGES.filter((language) => language !== "en"))("%s has the same keys as English", (language) => {
            const other = describeNamespace(language, namespace);
            expect(Object.keys(other).sort()).toEqual(Object.keys(english).sort());
        });

        it.each(LANGUAGES.filter((language) => language !== "en"))("%s keeps every {{placeholder}}", (language) => {
            const other = describeNamespace(language, namespace);
            Object.entries(english).forEach(([key, { placeholders: expected }]) => {
                expect({ key, placeholders: sorted(other[key]?.placeholders || []) }).toEqual({
                    key,
                    placeholders: sorted(expected),
                });
            });
        });

        it.each(LANGUAGES)("%s has every plural form its language needs, and no empty strings", (language) => {
            const categories = new Intl.PluralRules(language).resolvedOptions().pluralCategories;
            Object.entries(describeNamespace(language, namespace)).forEach(([key, { forms, values }]) => {
                values.forEach((value) => expect({ key, empty: String(value).trim() === "" }).toEqual({ key, empty: false }));
                if (forms.has("")) {
                    // Not a plural key: must not also have plural forms.
                    expect({ key, forms: sorted(forms) }).toEqual({ key, forms: [""] });
                    return;
                }
                categories.forEach((category) => expect({ key, has: forms.has(category) ? category : null }).toEqual({ key, has: category }));
            });
        });
    });

    it("keep emergency numbers as digits in every SOS string that mentions them", () => {
        const english = flatten(readJson(path.join(LOCALES_DIR, "en", "sos.json")));
        LANGUAGES.forEach((language) => {
            const translated = flatten(readJson(path.join(LOCALES_DIR, language, "sos.json")));
            Object.entries(english).forEach(([key, value]) => {
                ["108", "112", "SOS"].forEach((token) => {
                    if (String(value).includes(token)) {
                        expect({ key, language, token, present: String(translated[key]).includes(token) }).toEqual({
                            key,
                            language,
                            token,
                            present: true,
                        });
                    }
                });
            });
        });
    });

    it("translate the iOS permission prompts for every non-English language", () => {
        const expected = ["NSHealthShareUsageDescription", "NSLocationWhenInUseUsageDescription"];
        LANGUAGES.filter((language) => language !== "en").forEach((language) => {
            const native = readJson(path.join(LOCALES_DIR, "native", `${language}.json`));
            expect(Object.keys(native.ios).sort()).toEqual(expected);
            expect(native.ios.NSLocationWhenInUseUsageDescription).toMatch(/SOS/);
        });
        const { expo } = require("../app.config.js")();
        expect(Object.keys(expo.locales).sort()).toEqual(LANGUAGES.filter((language) => language !== "en"));
    });
});
