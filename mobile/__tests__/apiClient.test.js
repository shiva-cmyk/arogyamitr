import { ApiError, createApiClient, NETWORK_ERROR_MESSAGE } from "../src/api/client";

const BASE = "https://api.test";

const memoryTokens = (initial = {}) => {
    let tokens = { accessToken: null, refreshToken: null, ...initial };
    return {
        getAccessToken: async () => tokens.accessToken,
        getRefreshToken: async () => tokens.refreshToken,
        setTokens: jest.fn(async (next) => {
            tokens = { ...tokens, ...next };
        }),
        clear: jest.fn(async () => {
            tokens = { accessToken: null, refreshToken: null };
        }),
        peek: () => tokens,
    };
};

const json = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
});

// Routes requests to handlers by "METHOD path"; records every call.
const fakeFetch = (routes) => {
    const fn = jest.fn(async (url, init) => {
        const key = `${init.method} ${url.replace(BASE, "")}`;
        const handler = routes[key];
        if (!handler) throw new Error(`Unexpected request ${key}`);
        return handler(init, fn.mock.calls.length);
    });
    return fn;
};

describe("API client", () => {
    it("unwraps the { success, data } envelope and sends the bearer token", async () => {
        const fetchImpl = fakeFetch({
            "GET /api/auth/me": () => json(200, { success: true, data: { name: "Asha" } }),
        });
        const client = createApiClient({
            baseUrl: BASE,
            tokenStore: memoryTokens({ accessToken: "A1" }),
            fetchImpl,
        });

        await expect(client.request("/auth/me")).resolves.toEqual({ name: "Asha" });
        const [, init] = fetchImpl.mock.calls[0];
        expect(init.headers.Authorization).toBe("Bearer A1");
        expect(init.headers["X-Client"]).toBe("mobile");
    });

    it("throws ApiError with the server's message and field errors", async () => {
        const client = createApiClient({
            baseUrl: BASE,
            tokenStore: memoryTokens({ accessToken: "A1" }),
            fetchImpl: fakeFetch({
                "POST /api/emergencies": () =>
                    json(400, { success: false, message: "Validation failed", errors: { patientLocation: "required" } }),
            }),
        });

        const error = await client.request("/emergencies", { method: "POST", body: {} }).catch((e) => e);
        expect(error).toBeInstanceOf(ApiError);
        expect(error.status).toBe(400);
        expect(error.message).toBe("Validation failed");
        expect(error.errors).toEqual({ patientLocation: "required" });
    });

    it("reports network failures as status 0", async () => {
        const client = createApiClient({
            baseUrl: BASE,
            tokenStore: memoryTokens(),
            fetchImpl: jest.fn(async () => {
                throw new TypeError("Network request failed");
            }),
        });

        const error = await client.request("/health").catch((e) => e);
        expect(error.status).toBe(0);
        expect(error.message).toBe(NETWORK_ERROR_MESSAGE);
    });

    it("stores the refresh token when login returns one", async () => {
        const tokens = memoryTokens();
        const fetchImpl = fakeFetch({
            "POST /api/auth/login": () =>
                json(200, { success: true, data: { token: "A1", refreshToken: "R1", user: { id: "u1" } } }),
        });
        const client = createApiClient({ baseUrl: BASE, tokenStore: tokens, fetchImpl });

        await expect(client.login("a@b.in", "pw")).resolves.toEqual({ id: "u1" });
        expect(tokens.peek()).toEqual({ accessToken: "A1", refreshToken: "R1" });
        expect(fetchImpl.mock.calls[0][1].headers["X-Client"]).toBe("mobile");
        expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBeUndefined();
    });

    it("works with a login that has no refresh token (current backend)", async () => {
        const tokens = memoryTokens();
        const client = createApiClient({
            baseUrl: BASE,
            tokenStore: tokens,
            fetchImpl: fakeFetch({
                "POST /api/auth/login": () => json(200, { success: true, data: { token: "A1", user: { id: "u1" } } }),
            }),
        });

        await client.login("a@b.in", "pw");
        expect(tokens.peek()).toEqual({ accessToken: "A1", refreshToken: null });
    });

    it("refreshes once on 401 and retries the request with the new token", async () => {
        const tokens = memoryTokens({ accessToken: "OLD", refreshToken: "R1" });
        const fetchImpl = fakeFetch({
            "GET /api/vitals/summary": (init) =>
                init.headers.Authorization === "Bearer NEW"
                    ? json(200, { success: true, data: ["ok"] })
                    : json(401, { success: false, message: "Invalid or expired authentication token" }),
            "POST /api/auth/refresh": (init) => {
                expect(init.headers["X-Client"]).toBe("mobile");
                expect(JSON.parse(init.body)).toEqual({ refreshToken: "R1" });
                return json(200, { success: true, data: { token: "NEW", refreshToken: "R2" } });
            },
        });
        const onSessionExpired = jest.fn();
        const client = createApiClient({ baseUrl: BASE, tokenStore: tokens, fetchImpl, onSessionExpired });

        await expect(client.request("/vitals/summary")).resolves.toEqual(["ok"]);
        expect(tokens.peek()).toEqual({ accessToken: "NEW", refreshToken: "R2" });
        expect(onSessionExpired).not.toHaveBeenCalled();
    });

    it("shares one refresh between concurrent 401s", async () => {
        const tokens = memoryTokens({ accessToken: "OLD", refreshToken: "R1" });
        let refreshes = 0;
        const fetchImpl = fakeFetch({
            "GET /api/a": (init) =>
                init.headers.Authorization === "Bearer NEW" ? json(200, { success: true, data: "a" }) : json(401, {}),
            "GET /api/b": (init) =>
                init.headers.Authorization === "Bearer NEW" ? json(200, { success: true, data: "b" }) : json(401, {}),
            "POST /api/auth/refresh": async () => {
                refreshes += 1;
                await new Promise((resolve) => setTimeout(resolve, 10));
                return json(200, { success: true, data: { token: "NEW" } });
            },
        });
        const client = createApiClient({ baseUrl: BASE, tokenStore: tokens, fetchImpl });

        await expect(Promise.all([client.request("/a"), client.request("/b")])).resolves.toEqual(["a", "b"]);
        expect(refreshes).toBe(1);
        // No rotated token: keep the old refresh token.
        expect(tokens.peek().refreshToken).toBe("R1");
    });

    it("signs out and asks to re-login when the refresh is refused", async () => {
        const tokens = memoryTokens({ accessToken: "OLD", refreshToken: "R1" });
        const onSessionExpired = jest.fn();
        const client = createApiClient({
            baseUrl: BASE,
            tokenStore: tokens,
            onSessionExpired,
            fetchImpl: fakeFetch({
                "GET /api/notifications": () => json(401, {}),
                "POST /api/auth/refresh": () => json(401, { success: false, message: "Refresh token revoked" }),
            }),
        });

        const error = await client.request("/notifications").catch((e) => e);
        expect(error.status).toBe(401);
        expect(onSessionExpired).toHaveBeenCalledTimes(1);
        expect(tokens.clear).toHaveBeenCalled();
    });

    it("asks to re-login on 401 when there is no refresh token", async () => {
        const tokens = memoryTokens({ accessToken: "OLD" });
        const onSessionExpired = jest.fn();
        const fetchImpl = fakeFetch({ "GET /api/notifications": () => json(401, {}) });
        const client = createApiClient({ baseUrl: BASE, tokenStore: tokens, fetchImpl, onSessionExpired });

        await expect(client.request("/notifications")).rejects.toMatchObject({ status: 401 });
        expect(onSessionExpired).toHaveBeenCalledTimes(1);
        expect(fetchImpl).toHaveBeenCalledTimes(1); // no refresh attempt
    });

    it("does not retry forever if the refreshed token is also rejected", async () => {
        const tokens = memoryTokens({ accessToken: "OLD", refreshToken: "R1" });
        const onSessionExpired = jest.fn();
        const fetchImpl = fakeFetch({
            "GET /api/x": () => json(401, {}),
            "POST /api/auth/refresh": () => json(200, { success: true, data: { token: "NEW" } }),
        });
        const client = createApiClient({ baseUrl: BASE, tokenStore: tokens, fetchImpl, onSessionExpired });

        await expect(client.request("/x")).rejects.toMatchObject({ status: 401 });
        expect(fetchImpl).toHaveBeenCalledTimes(3); // request, refresh, one retry
        expect(onSessionExpired).toHaveBeenCalledTimes(1);
    });

    it("keeps the session when the refresh fails only because the phone is offline", async () => {
        const tokens = memoryTokens({ accessToken: "OLD", refreshToken: "R1" });
        const onSessionExpired = jest.fn();
        const fetchImpl = jest.fn(async (url) => {
            if (url.endsWith("/auth/refresh")) throw new TypeError("Network request failed");
            return json(401, {});
        });
        const client = createApiClient({ baseUrl: BASE, tokenStore: tokens, fetchImpl, onSessionExpired });

        await expect(client.request("/x")).rejects.toMatchObject({ status: 0 });
        expect(onSessionExpired).not.toHaveBeenCalled();
        expect(tokens.peek()).toEqual({ accessToken: "OLD", refreshToken: "R1" });
    });
});
