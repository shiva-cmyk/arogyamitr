const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const request = require("supertest");
const { io: connect } = require("socket.io-client");

const app = require("../src/app");
const { initSocket, closeSocketServer } = require("../src/config/socket");
const { connectTestDatabase, closeTestDatabase } = require("./helpers/db");
const { auth, registerAndLogin } = require("./helpers/factory");

let server;
let url;
const clients = [];

const open = (token) => {
    const client = connect(url, {
        auth: { token },
        reconnection: false,
        transports: ["websocket"],
    });
    clients.push(client);
    return client;
};

const waitFor = (client, event) =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), 5000);
        client.once(event, (payload) => {
            clearTimeout(timer);
            resolve(payload);
        });
    });

before(async () => {
    await connectTestDatabase();
    server = http.createServer(app);
    initSocket(server);
    await new Promise((resolve) => server.listen(0, resolve));
    url = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    clients.forEach((client) => client.close());
    await closeSocketServer();
    await closeTestDatabase();
});

describe("Sockets follow the session", () => {
    it("disconnects a device's socket when its session is signed out", async () => {
        const user = await registerAndLogin("PATIENT");
        const client = open(user.token);
        await waitFor(client, "connect");

        const disconnected = waitFor(client, "disconnect");
        await request(app).post("/api/auth/logout").set(auth(user.token)).expect(200);

        assert.equal(await disconnected, "io server disconnect");

        // The same (still unexpired) access token can't reconnect.
        const retry = open(user.token);
        const error = await waitFor(retry, "connect_error");
        assert.equal(error.message, "Authentication required");
    });
});
