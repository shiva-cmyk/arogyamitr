import { io } from "socket.io-client";

import { getToken } from "./auth";
import { API_URL } from "./config";

// Connects only after login; the server rejects sockets without a valid JWT.
// The auth callback runs on every (re)connect, so it always sends the
// current token.
const socket = io(API_URL, {
    withCredentials: true,
    autoConnect: false,
    auth: (callback) => callback({ token: getToken() }),
});

export default socket;
