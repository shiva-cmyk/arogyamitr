import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { api, onUnauthorized } from "./api";
import { onSessionChange, refreshSession, removeToken, saveToken } from "../auth";
import socket from "../socket";

const AuthContext = createContext(null);

// Other tabs hear about sign-outs, so a shared computer is never left
// signed in in a forgotten tab.
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("arogya-auth") : null;

const toUser = (user) => ({
    id: user.id || user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone,
});

export const AuthProvider = ({ children }) => {
    const queryClient = useQueryClient();
    const [user, setUser] = useState(null);
    // Unknown until the refresh cookie has been tried.
    const [status, setStatus] = useState("loading");

    // Local sign-out: forget everything this tab holds.
    const clearSession = useCallback(() => {
        socket.disconnect();
        removeToken();
        queryClient.clear();
        setUser(null);
        setStatus("anonymous");
    }, [queryClient]);

    const startSession = useCallback((data) => {
        saveToken(data.token, data.expiresIn);
        setUser(toUser(data.user));
        setStatus("authenticated");
        if (!socket.connected) socket.connect();
    }, []);

    // Restore the session on load (or in a new tab) from the refresh cookie.
    useEffect(() => {
        let cancelled = false;

        refreshSession()
            .then((data) => {
                if (cancelled) return;
                if (data) startSession(data);
                else setStatus("anonymous");
            })
            .catch(() => !cancelled && setStatus("anonymous"));

        return () => {
            cancelled = true;
        };
    }, [startSession]);

    // A background refresh that finds the session gone signs this tab out.
    useEffect(
        () =>
            onSessionChange((data) => {
                if (!data) clearSession();
            }),
        [clearSession]
    );

    useEffect(() => onUnauthorized(clearSession), [clearSession]);

    useEffect(() => {
        if (!channel) return undefined;
        const onMessage = (event) => event.data === "logout" && clearSession();
        channel.addEventListener("message", onMessage);
        return () => channel.removeEventListener("message", onMessage);
    }, [clearSession]);

    const logout = useCallback(async () => {
        try {
            await api("/auth/logout", { method: "POST" });
        } catch {
            // Signed out locally either way; the session expires on its own.
        }
        clearSession();
        channel?.postMessage("logout");
    }, [clearSession]);

    // Signs out every device, including this one.
    const logoutEverywhere = useCallback(async () => {
        await api("/auth/logout-all", { method: "POST" });
        clearSession();
        channel?.postMessage("logout");
    }, [clearSession]);

    const login = useCallback(
        async (email, password) => {
            const data = await api("/auth/login", { method: "POST", body: { email, password } });
            startSession(data);
            return data.user;
        },
        [startSession]
    );

    const register = useCallback(
        async (details) => {
            await api("/auth/register", { method: "POST", body: details });
            return login(details.email, details.password);
        },
        [login]
    );

    const value = useMemo(
        () => ({ user, status, login, register, logout, logoutEverywhere, startSession }),
        [user, status, login, register, logout, logoutEverywhere, startSession]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
    const context = useContext(AuthContext);

    if (!context) {
        throw new Error("useAuth must be used inside AuthProvider");
    }

    return context;
};
