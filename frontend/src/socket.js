import { io } from "socket.io-client";

import { getFreshToken, getToken, refreshSession } from "./auth";
import { API_URL } from "./config";

// Connects only after login; the server rejects sockets without a valid
// access token. The auth callback runs on every (re)connect, so it always
// sends a current token, refreshing it first when it is about to expire.
const socket = io(API_URL, {
    withCredentials: true,
    autoConnect: false,
    auth: (callback) => {
        getFreshToken()
            .catch(() => getToken())
            .then((token) => callback({ token }));
    },
});

// A rejected handshake (e.g. the token expired between fetch and connect)
// is not retried automatically by socket.io: refresh once and try again.
let retriedAuth = false;

socket.on("connect", () => {
    retriedAuth = false;
});

socket.on("connect_error", async (error) => {
    if (error.message !== "Authentication required" || retriedAuth || !getToken()) {
        return;
    }

    retriedAuth = true;

    if (await refreshSession().catch(() => null)) {
        socket.connect();
    }
});

export default socket;
