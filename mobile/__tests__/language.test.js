import { LANGUAGE_KEY, LANGUAGE_PENDING_KEY, createLanguageSync } from "../src/i18n/languageSync";
import { localeFor, normalizeLanguage, resolveInitialLanguage } from "../src/i18n/languages";
import { FallbackPluralRules } from "../src/i18n/pluralRules";

const memoryStorage = (initial = {}) => {
    const data = { ...initial };
    return {
        data,
        getItem: jest.fn(async (key) => (key in data ? data[key] : null)),
        setItem: jest.fn(async (key, value) => {
            data[key] = String(value);
        }),
        removeItem: jest.fn(async (key) => {
            delete data[key];
        }),
    };
};

const fakeI18n = (language = "en") => ({
    language,
    changeLanguage: jest.fn(async function changeLanguage(next) {
        this.language = next;
    }),
});

const setUp = ({ stored = {}, language = "en", savePreference } = {}) => {
    const storage = memoryStorage(stored);
    const i18n = fakeI18n(language);
    const save = savePreference || jest.fn(async (preferredLanguage) => ({ id: "u1", preferredLanguage }));
    return { storage, i18n, save, sync: createLanguageSync({ i18n, storage, savePreference: save }) };
};

describe("language selection", () => {
    it("normalises language codes and locales", () => {
        expect(normalizeLanguage("hi-IN")).toBe("hi");
        expect(normalizeLanguage("TE_in")).toBe("te");
        expect(normalizeLanguage("ta")).toBeNull();
        expect(localeFor("te")).toBe("te-IN");
        expect(localeFor("fr")).toBe("en-IN");
    });

    it("starts with the saved choice, else a Hindi/Telugu phone, else English", () => {
        const telugu = [{ languageCode: "te", languageTag: "te-IN" }];
        expect(resolveInitialLanguage({ saved: "hi", deviceLocales: telugu })).toBe("hi");
        expect(resolveInitialLanguage({ saved: null, deviceLocales: telugu })).toBe("te");
        expect(resolveInitialLanguage({ deviceLocales: [{ languageCode: "ta" }, { languageCode: "hi" }] })).toBe("hi");
        expect(resolveInitialLanguage({ deviceLocales: [{ languageCode: "ta" }] })).toBe("en");
        expect(resolveInitialLanguage()).toBe("en");
    });

    it("restores the saved choice at start-up", async () => {
        const { sync, i18n } = setUp({ stored: { [LANGUAGE_KEY]: "te" } });
        await expect(sync.restore([{ languageCode: "hi" }])).resolves.toBe("te");
        expect(i18n.language).toBe("te");
    });

    it("applies a choice at once, saves it and sends it to the account when signed in", async () => {
        const { sync, i18n, storage, save } = setUp();
        const result = await sync.choose("hi", { signedIn: true });

        expect(i18n.changeLanguage).toHaveBeenCalledWith("hi");
        expect(storage.data[LANGUAGE_KEY]).toBe("hi");
        expect(save).toHaveBeenCalledWith("hi");
        expect(storage.data[LANGUAGE_PENDING_KEY]).toBeUndefined();
        expect(result).toMatchObject({ ok: true, synced: true, user: { preferredLanguage: "hi" } });
    });

    it("keeps the choice on the phone when the server can't save it", async () => {
        const save = jest.fn(async () => {
            throw new Error("offline");
        });
        const { sync, i18n, storage } = setUp({ savePreference: save });
        const result = await sync.choose("te", { signedIn: true });

        expect(i18n.language).toBe("te");
        expect(storage.data[LANGUAGE_KEY]).toBe("te");
        expect(storage.data[LANGUAGE_PENDING_KEY]).toBe("1");
        expect(result).toMatchObject({ ok: true, synced: false });
    });

    it("ignores languages the app doesn't ship", async () => {
        const { sync, i18n, save } = setUp({ language: "hi" });
        await expect(sync.choose("fr", { signedIn: true })).resolves.toMatchObject({ ok: false, language: "hi" });
        expect(i18n.changeLanguage).not.toHaveBeenCalled();
        expect(save).not.toHaveBeenCalled();
    });

    it("applies the account's language after sign-in", async () => {
        const { sync, i18n, storage, save } = setUp({ stored: { [LANGUAGE_KEY]: "en" } });
        await expect(sync.applyAccount({ preferredLanguage: "te" })).resolves.toBe("te");
        expect(i18n.language).toBe("te");
        expect(storage.data[LANGUAGE_KEY]).toBe("te");
        expect(save).not.toHaveBeenCalled();
    });

    it("sends a choice made while signed out to the account at sign-in", async () => {
        const { sync, i18n, storage, save } = setUp();
        await sync.choose("hi", { signedIn: false });
        expect(storage.data[LANGUAGE_PENDING_KEY]).toBe("1");
        expect(save).not.toHaveBeenCalled();

        await expect(sync.applyAccount({ preferredLanguage: "en" })).resolves.toBe("hi");
        expect(save).toHaveBeenCalledWith("hi");
        expect(i18n.language).toBe("hi");
        expect(storage.data[LANGUAGE_PENDING_KEY]).toBeUndefined();
    });

    it("keeps the current language when the account has none", async () => {
        const { sync, i18n } = setUp({ language: "te" });
        await expect(sync.applyAccount({ preferredLanguage: null })).resolves.toBe("te");
        expect(i18n.changeLanguage).not.toHaveBeenCalled();
    });
});

describe("plural rules fallback (for engines without Intl.PluralRules)", () => {
    it("follows CLDR for en, hi and te", () => {
        expect(new FallbackPluralRules("en").select(1)).toBe("one");
        expect(new FallbackPluralRules("en").select(0)).toBe("other");
        expect(new FallbackPluralRules("hi-IN").select(0)).toBe("one");
        expect(new FallbackPluralRules("hi").select(2)).toBe("other");
        expect(new FallbackPluralRules("te").select(1)).toBe("one");
        expect(new FallbackPluralRules("te").select(5)).toBe("other");
        expect(new FallbackPluralRules("te").resolvedOptions().pluralCategories).toEqual(["one", "other"]);
    });
});

describe("translated app text", () => {
    const i18n = require("../src/i18n").default;
    const { statusHeadline, etaText } = require("../src/lib/emergency");
    const { formatInteger, formatReading, formatRelative } = require("../src/lib/format");

    afterAll(() => i18n.changeLanguage("en"));

    it.each(["en", "hi", "te"])("%s: SOS fallback still says 108 / 112", async (language) => {
        await i18n.changeLanguage(language);
        const headline = statusHeadline({ status: "REQUESTED", routingStatus: "NO_HOSPITAL_AVAILABLE" });
        expect(headline.tone).toBe("danger");
        expect(headline.detail).toMatch(/108/);
        expect(headline.detail).toMatch(/112/);
    });

    it.each(["en", "hi", "te"])("%s: numbers use Latin digits and Indian grouping", async (language) => {
        await i18n.changeLanguage(language);
        expect(formatInteger(1234567)).toBe("12,34,567");
        expect(formatReading("STEPS", { value: 12345 })).toMatch(/^12,345 /);
        expect(formatReading("BLOOD_PRESSURE", { systolic: 120, diastolic: 80 }, "mmHg")).toBe("120/80 mmHg");
    });

    it("uses plural forms", async () => {
        await i18n.changeLanguage("te");
        const now = Date.parse("2026-11-05T10:00:00Z");
        expect(formatRelative("2026-11-05T09:59:00Z", now)).toBe("1 నిమిషం క్రితం");
        expect(formatRelative("2026-11-05T09:55:00Z", now)).toBe("5 నిమిషాల క్రితం");
        expect(etaText({ etaMinutes: 1 })).toBe("సుమారు 1 నిమిషం దూరంలో ఉంది");

        await i18n.changeLanguage("en");
        expect(formatReading("STEPS", { value: 1 })).toBe("1 step");
        expect(formatReading("STEPS", { value: 2 })).toBe("2 steps");
    });
});
