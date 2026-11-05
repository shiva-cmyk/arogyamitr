import AsyncStorage from "@react-native-async-storage/async-storage";

// Sync state (cursors, recently sent ids, counts) per signed-in user, so a
// shared phone never mixes two patients' cursors.
const keyFor = (userId) => `am.healthSync.v1.${userId}`;

export const createSyncStore = (userId) => ({
    load: async () => {
        try {
            const raw = await AsyncStorage.getItem(keyFor(userId));
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    },
    save: (state) => AsyncStorage.setItem(keyFor(userId), JSON.stringify(state)),
});

export const readSyncState = async (userId) => (userId ? createSyncStore(userId).load() : null);

// In-memory store for tests.
export const createMemoryStore = (initial = null) => {
    let state = initial ? JSON.parse(JSON.stringify(initial)) : null;
    return {
        load: async () => (state ? JSON.parse(JSON.stringify(state)) : null),
        save: async (next) => {
            state = JSON.parse(JSON.stringify(next));
        },
        peek: () => state,
    };
};
