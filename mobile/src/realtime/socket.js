import { useEffect, useRef } from "react";
import { io } from "socket.io-client";

import { apiClient } from "../api";
import { tokenStore } from "../api/tokenStore";
import { API_URL } from "../config";

// One shared connection. The auth callback runs on every (re)connect, so a
// refreshed access token is picked up automatically.
export const socket = io(API_URL, {
    autoConnect: false,
    transports: ["websocket"],
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    auth: (callback) => {
        tokenStore.getAccessToken().then(
            (token) => callback({ token }),
            () => callback({})
        );
    },
});

// The server refuses expired tokens with "Authentication required". Try a
// refresh once, then reconnect; otherwise wait for the next sign-in.
let refreshing = false;
socket.on("connect_error", async (error) => {
    if (refreshing || !/authentication/i.test(error?.message || "")) return;
    refreshing = true;
    try {
        if (await apiClient.refreshSession()) socket.connect();
    } catch {
        // Offline: socket.io keeps retrying on its own.
    } finally {
        refreshing = false;
    }
});

export const connectSocket = () => {
    if (!socket.connected) socket.connect();
};

export const disconnectSocket = () => socket.disconnect();

// Subscribes to an event for the component's lifetime; the latest handler
// is always used.
export const useSocketEvent = (event, handler) => {
    const handlerRef = useRef(handler);
    handlerRef.current = handler;

    useEffect(() => {
        const listener = (payload) => handlerRef.current(payload);
        socket.on(event, listener);
        return () => socket.off(event, listener);
    }, [event]);
};
