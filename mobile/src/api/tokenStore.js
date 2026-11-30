import * as SecureStore from "expo-secure-store";

// Tokens live in the Keychain / Android Keystore, never AsyncStorage.
// AFTER_FIRST_UNLOCK lets the background sync task read them while the
// phone is locked (iOS); they still never leave this device.
const OPTIONS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

const KEYS = {
    access: "am.accessToken",
    refresh: "am.refreshToken",
    userId: "am.userId",
};

let cache = null;

const load = async () => {
    if (!cache) {
        const [accessToken, refreshToken, userId] = await Promise.all([
            SecureStore.getItemAsync(KEYS.access, OPTIONS),
            SecureStore.getItemAsync(KEYS.refresh, OPTIONS),
            SecureStore.getItemAsync(KEYS.userId, OPTIONS),
        ]);
        cache = { accessToken, refreshToken, userId };
    }
    return cache;
};

const write = (key, value) =>
    value ? SecureStore.setItemAsync(key, value, OPTIONS) : SecureStore.deleteItemAsync(key, OPTIONS);

export const tokenStore = {
    getAccessToken: async () => (await load()).accessToken,
    getRefreshToken: async () => (await load()).refreshToken,
    getUserId: async () => (await load()).userId,

    setTokens: async ({ accessToken, refreshToken }) => {
        const current = await load();
        cache = { ...current, accessToken: accessToken || null, refreshToken: refreshToken || null };
        await Promise.all([write(KEYS.access, cache.accessToken), write(KEYS.refresh, cache.refreshToken)]);
    },

    setUserId: async (userId) => {
        const current = await load();
        cache = { ...current, userId: userId ? String(userId) : null };
        await write(KEYS.userId, cache.userId);
    },

    clear: async () => {
        cache = { accessToken: null, refreshToken: null, userId: null };
        await Promise.all(Object.values(KEYS).map((key) => SecureStore.deleteItemAsync(key, OPTIONS)));
    },
};
