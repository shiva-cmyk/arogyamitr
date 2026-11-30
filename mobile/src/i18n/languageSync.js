// Which language the app shows, and keeping it in step with the account.
//
// Order: the choice saved on this phone -> the account's preferredLanguage
// (applied after sign-in / session restore) -> the phone's language if it
// is Hindi or Telugu -> English.
//
// A choice made while signed out, or one the server couldn't save, is
// marked "pending" and sent to the account at the next sign-in, so the
// person holding the phone keeps the language they just picked.
import { normalizeLanguage, resolveInitialLanguage } from "./languages";

export const LANGUAGE_KEY = "am.language";
export const LANGUAGE_PENDING_KEY = "am.language.pending";

const quietly = async (promise, fallback = null) => {
    try {
        return await promise;
    } catch {
        return fallback;
    }
};

// i18n: { language, changeLanguage(code) }
// storage: AsyncStorage-like { getItem, setItem, removeItem }
// savePreference(code): sends { preferredLanguage } to the server; returns the user.
export const createLanguageSync = ({ i18n, storage, savePreference }) => {
    const apply = async (code) => {
        const language = normalizeLanguage(code);
        if (!language) return null;
        if (i18n.language !== language) await i18n.changeLanguage(language);
        return language;
    };

    const markPending = (pending) =>
        quietly(pending ? storage.setItem(LANGUAGE_PENDING_KEY, "1") : storage.removeItem(LANGUAGE_PENDING_KEY));

    // App start: saved choice, else the phone's language, else English.
    const restore = async (deviceLocales = []) => {
        const saved = await quietly(storage.getItem(LANGUAGE_KEY));
        return apply(resolveInitialLanguage({ saved, deviceLocales }));
    };

    // The patient picked a language. Applies at once, saves on the phone and,
    // when signed in, on the account. Never throws.
    const choose = async (code, { signedIn = false } = {}) => {
        const language = await apply(code);
        if (!language) return { ok: false, language: normalizeLanguage(i18n.language) };

        await quietly(storage.setItem(LANGUAGE_KEY, language));

        if (!signedIn) {
            await markPending(true);
            return { ok: true, language, synced: false };
        }

        try {
            const user = await savePreference(language);
            await markPending(false);
            return { ok: true, language, synced: true, user };
        } catch (error) {
            await markPending(true);
            return { ok: true, language, synced: false, error };
        }
    };

    // After sign-in or session restore.
    const applyAccount = async (user) => {
        const [pending, savedRaw] = await Promise.all([
            quietly(storage.getItem(LANGUAGE_PENDING_KEY)),
            quietly(storage.getItem(LANGUAGE_KEY)),
        ]);
        const saved = normalizeLanguage(savedRaw);
        const server = normalizeLanguage(user?.preferredLanguage);

        if (pending && saved) {
            if (saved === server) {
                await markPending(false);
            } else {
                try {
                    await savePreference(saved);
                    await markPending(false);
                } catch {
                    // Stay pending; try again at the next sign-in.
                }
            }
            return apply(saved);
        }

        if (server) {
            await quietly(storage.setItem(LANGUAGE_KEY, server));
            return apply(server);
        }

        return normalizeLanguage(i18n.language);
    };

    return { restore, choose, applyAccount };
};
