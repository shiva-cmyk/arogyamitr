import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { registerBackgroundSync } from "./backgroundSync";
import { getHealthProvider, loadHealthPrefs, saveHealthPrefs, unsupportedReason, unsupportedReasonKey } from "./index";
import { readSyncState } from "./sync/stateStore";
import { isSyncRunning, runHealthSync, subscribeToSync } from "./syncService";

const HealthSyncContext = createContext(null);

// Foreground syncs at most this often (background runs have their own
// schedule).
const FOREGROUND_MIN_GAP_MS = 2 * 60 * 1000;

export const HealthSyncProvider = ({ children }) => {
    const { user, status } = useAuth();
    const [prefs, setPrefs] = useState(null);
    const [availability, setAvailability] = useState(null);
    const [permissions, setPermissions] = useState(null);
    const [syncState, setSyncState] = useState(null);
    const [syncing, setSyncing] = useState(isSyncRunning());
    const [lastResult, setLastResult] = useState(null);

    const provider = prefs ? getHealthProvider(prefs) : null;

    const refreshStatus = useCallback(async () => {
        const nextPrefs = await loadHealthPrefs();
        setPrefs(nextPrefs);
        const nextProvider = getHealthProvider(nextPrefs);

        if (!nextProvider) {
            setAvailability({ available: false, reason: unsupportedReason(), reasonKey: unsupportedReasonKey() });
            setPermissions(null);
        } else {
            const nextAvailability = await nextProvider.isAvailable();
            setAvailability(nextAvailability);
            setPermissions(
                nextAvailability.available ? await nextProvider.getPermissions().catch(() => null) : null
            );
        }

        if (user?.id) setSyncState(await readSyncState(user.id));
    }, [user?.id]);

    useEffect(() => {
        if (status === "authenticated") refreshStatus();
    }, [status, refreshStatus]);

    useEffect(
        () =>
            subscribeToSync(async (event) => {
                setSyncing(event.type === "started");
                if (event.type === "finished") {
                    setLastResult(event.result);
                    if (user?.id) setSyncState(await readSyncState(user.id));
                }
            }),
        [user?.id]
    );

    // Sync whenever the app comes back to the foreground.
    useEffect(() => {
        if (status !== "authenticated") return undefined;
        const subscription = AppState.addEventListener("change", (next) => {
            if (next !== "active") return;
            const last = syncState?.lastRun?.at ? Date.parse(syncState.lastRun.at) : 0;
            if (Date.now() - last > FOREGROUND_MIN_GAP_MS) runHealthSync({ reason: "foreground" });
        });
        return () => subscription.remove();
    }, [status, syncState?.lastRun?.at]);

    const syncNow = useCallback(() => runHealthSync({ reason: "manual" }), []);

    // Asks the OS for read permission, then turns sync on.
    const connect = useCallback(async () => {
        const current = getHealthProvider(await loadHealthPrefs());
        if (!current) return { errorKey: unsupportedReasonKey() };

        const nextAvailability = await current.isAvailable();
        if (!nextAvailability.available) {
            setAvailability(nextAvailability);
            return nextAvailability.reasonKey ? { errorKey: nextAvailability.reasonKey } : { error: nextAvailability.reason };
        }

        try {
            const granted = await current.requestPermissions();
            setPermissions(granted);
            if (granted.granted.length === 0) {
                return { errorKey: "health:settings.noneShared" };
            }
            setPrefs(await saveHealthPrefs({ syncEnabled: true }));
            await registerBackgroundSync();
            runHealthSync({ reason: "connected" });
            return { ok: true };
        } catch (error) {
            if (error?.i18nKey) return { errorKey: error.i18nKey };
            return error?.message ? { error: error.message } : { errorKey: "health:settings.permissionFailed" };
        }
    }, []);

    const setSyncEnabled = useCallback(async (syncEnabled) => {
        setPrefs(await saveHealthPrefs({ syncEnabled }));
    }, []);

    const setUseDemoData = useCallback(
        async (useDemoData) => {
            await saveHealthPrefs({ useDemoData });
            await refreshStatus();
        },
        [refreshStatus]
    );

    const value = useMemo(
        () => ({
            prefs,
            provider,
            availability,
            permissions,
            syncState,
            syncing,
            lastResult,
            syncNow,
            connect,
            refreshStatus,
            setSyncEnabled,
            setUseDemoData,
        }),
        [prefs, provider, availability, permissions, syncState, syncing, lastResult, syncNow, connect, refreshStatus, setSyncEnabled, setUseDemoData]
    );

    return <HealthSyncContext.Provider value={value}>{children}</HealthSyncContext.Provider>;
};

export const useHealthSync = () => {
    const context = useContext(HealthSyncContext);
    if (!context) throw new Error("useHealthSync must be used inside HealthSyncProvider");
    return context;
};
