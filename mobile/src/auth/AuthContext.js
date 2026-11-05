import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { apiClient, endpoints, onSessionExpired } from "../api";
import { tokenStore } from "../api/tokenStore";
import { registerBackgroundSync, unregisterBackgroundSync } from "../health/backgroundSync";
import { runHealthSync } from "../health/syncService";
import { registerForPush, unregisterPush } from "../push/push";
import { connectSocket, disconnectSocket } from "../realtime/socket";

const AuthContext = createContext(null);
const USER_KEY = "am.user";

const toUser = (raw) => ({
    id: String(raw.id || raw._id),
    name: raw.name,
    email: raw.email,
    role: raw.role,
    phone: raw.phone,
});

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    // loading | anonymous | authenticated
    const [status, setStatus] = useState("loading");
    const [notice, setNotice] = useState(null);
    const [pushStatus, setPushStatus] = useState(null);

    const startSession = useCallback(async (nextUser) => {
        setUser(nextUser);
        setStatus("authenticated");
        await tokenStore.setUserId(nextUser.id);
        await AsyncStorage.setItem(USER_KEY, JSON.stringify(nextUser)).catch(() => {});
        connectSocket();
        // Side work; none of it may block the patient from using the app.
        registerForPush().then(setPushStatus);
        registerBackgroundSync();
        runHealthSync({ reason: "sign-in" });
    }, []);

    const endSession = useCallback(async (message) => {
        disconnectSocket();
        await AsyncStorage.removeItem(USER_KEY).catch(() => {});
        setUser(null);
        setStatus("anonymous");
        setNotice(message || null);
    }, []);

    // Restore a stored session. If the server can't be reached, carry on
    // with the cached profile so SOS and call buttons still work offline.
    useEffect(() => {
        let cancelled = false;

        (async () => {
            if (!(await tokenStore.getAccessToken())) {
                if (!cancelled) setStatus("anonymous");
                return;
            }

            try {
                const me = toUser(await endpoints.me());
                if (!cancelled) await startSession(me);
            } catch (error) {
                if (cancelled) return;
                const cached = await AsyncStorage.getItem(USER_KEY).catch(() => null);
                if (error.status === 0 && cached) {
                    await startSession(JSON.parse(cached));
                } else if (error.status !== 401) {
                    // 401 is handled by onSessionExpired below.
                    setStatus("anonymous");
                }
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [startSession]);

    useEffect(
        () =>
            onSessionExpired(() => {
                endSession("Your session has expired. Please sign in again.");
            }),
        [endSession]
    );

    const login = useCallback(
        async (email, password) => {
            const raw = await apiClient.login(email.trim().toLowerCase(), password);
            const nextUser = toUser(raw);

            if (nextUser.role !== "PATIENT") {
                await apiClient.logout();
                const error = new Error("This app is for patients. Doctors and hospitals can use the Arogya Mitra website.");
                error.status = 403;
                throw error;
            }

            setNotice(null);
            await startSession(nextUser);
            return nextUser;
        },
        [startSession]
    );

    const logout = useCallback(async () => {
        await unregisterPush(); // needs the token, so before clearing it
        await unregisterBackgroundSync();
        await apiClient.logout();
        await endSession(null);
    }, [endSession]);

    const value = useMemo(
        () => ({ user, status, notice, pushStatus, login, logout, retryPush: () => registerForPush().then(setPushStatus) }),
        [user, status, notice, pushStatus, login, logout]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) throw new Error("useAuth must be used inside AuthProvider");
    return context;
};
