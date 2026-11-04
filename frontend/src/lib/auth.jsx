import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { api, onUnauthorized } from "./api";
import { getToken, removeToken, saveToken } from "../auth";
import socket from "../socket";

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
    const queryClient = useQueryClient();
    const [user, setUser] = useState(null);
    const [status, setStatus] = useState(getToken() ? "loading" : "anonymous");

    const logout = useCallback(() => {
        socket.disconnect();
        removeToken();
        queryClient.clear();
        setUser(null);
        setStatus("anonymous");
    }, [queryClient]);

    // Restore the session from a stored token.
    useEffect(() => {
        if (!getToken()) return undefined;

        let cancelled = false;

        api("/auth/me")
            .then((me) => {
                if (cancelled) return;
                setUser({ id: me._id, name: me.name, email: me.email, role: me.role, phone: me.phone });
                setStatus("authenticated");
                socket.connect();
            })
            .catch(() => !cancelled && logout());

        return () => {
            cancelled = true;
        };
    }, [logout]);

    useEffect(() => onUnauthorized(logout), [logout]);

    const login = useCallback(async (email, password) => {
        const data = await api("/auth/login", { method: "POST", body: { email, password } });

        saveToken(data.token);
        setUser(data.user);
        setStatus("authenticated");
        socket.connect();

        return data.user;
    }, []);

    const register = useCallback(
        async (details) => {
            await api("/auth/register", { method: "POST", body: details });
            return login(details.email, details.password);
        },
        [login]
    );

    const value = useMemo(
        () => ({ user, status, login, register, logout }),
        [user, status, login, register, logout]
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
