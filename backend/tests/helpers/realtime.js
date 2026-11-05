// A real HTTP + Socket.IO server for tests that need live events, plus
// small promise helpers for socket.io-client.
const http = require("node:http");
const { io: connect } = require("socket.io-client");

const app = require("../../src/app");
const { initSocket } = require("../../src/config/socket");

const startRealtimeServer = async () => {
    const server = http.createServer(app);
    initSocket(server);

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

    const url = `http://127.0.0.1:${server.address().port}`;
    const clients = [];

    const openClient = async (token) => {
        const client = connect(url, {
            auth: { token },
            reconnection: false,
            transports: ["websocket"],
        });

        clients.push(client);
        await waitFor(client, "connect");

        return client;
    };

    const stop = async () => {
        clients.forEach((client) => client.close());
        await new Promise((resolve) => server.close(resolve));
    };

    return { url, openClient, stop };
};

const waitFor = (client, event, timeoutMs = 5000) =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(
            () => reject(new Error(`Timed out waiting for ${event}`)),
            timeoutMs
        );

        client.once(event, (payload) => {
            clearTimeout(timer);
            resolve(payload);
        });
    });

// Resolves true if the event arrives within `ms`, false otherwise.
const receives = (client, event, ms = 300) =>
    new Promise((resolve) => {
        const listener = () => {
            clearTimeout(timer);
            resolve(true);
        };
        const timer = setTimeout(() => {
            client.off(event, listener);
            resolve(false);
        }, ms);

        client.once(event, listener);
    });

const emitAck = (client, event, payload) =>
    new Promise((resolve) => client.emit(event, payload, resolve));

module.exports = {
    startRealtimeServer,
    waitFor,
    receives,
    emitAck,
};
