// Runs one health sync for the signed-in patient. Shared by the foreground
// ("Sync now", app foreground, pull-to-refresh) and the background task;
// only one run happens at a time.
import { endpoints, isProfileMissing } from "../api";
import { tokenStore } from "../api/tokenStore";
import { getHealthProvider, loadHealthPrefs } from "./index";
import { syncHealth } from "./sync/engine";
import { createSyncStore } from "./sync/stateStore";

const listeners = new Set();
let inflight = null;

export const subscribeToSync = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

const emit = (event) => listeners.forEach((listener) => listener(event));

export const isSyncRunning = () => Boolean(inflight);

// Vitals need a patient profile; create an empty one rather than failing
// (the same rule the SOS flow uses). Details can be filled in later.
const uploadVitals = async (readings) => {
    try {
        return await endpoints.uploadVitals(readings);
    } catch (error) {
        if (!isProfileMissing(error)) throw error;
        await endpoints.createEmptyProfile();
        return endpoints.uploadVitals(readings);
    }
};

export const runHealthSync = ({ reason = "manual", budgetMs } = {}) => {
    if (inflight) return inflight;

    inflight = (async () => {
        const [userId, token] = await Promise.all([tokenStore.getUserId(), tokenStore.getAccessToken()]);
        if (!userId || !token) return { skipped: "signed-out" };

        const prefs = await loadHealthPrefs();
        if (!prefs.syncEnabled) return { skipped: "disabled" };

        const provider = getHealthProvider(prefs);
        if (!provider) return { skipped: "unsupported" };

        const availability = await provider.isAvailable();
        if (!availability.available) return { skipped: "unavailable", reason: availability.reason };

        const permissions = await provider.getPermissions();
        if (permissions.granted.length === 0) return { skipped: "no-permission" };

        emit({ type: "started", reason });

        const { run } = await syncHealth({
            provider,
            upload: uploadVitals,
            store: createSyncStore(userId),
            types: provider.supportedTypes.filter((type) => permissions.granted.includes(type)),
            budgetMs,
            reason,
        });

        return { run };
    })()
        .catch((error) => ({ error: error?.message || String(error) }))
        .then((result) => {
            emit({ type: "finished", result });
            return result;
        })
        .finally(() => {
            inflight = null;
        });

    return inflight;
};
