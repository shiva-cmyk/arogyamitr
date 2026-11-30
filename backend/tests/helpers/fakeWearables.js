// Stand-ins for the Withings and Terra HTTP APIs, on one local port (point
// WITHINGS_API_URL and TERRA_API_URL at it). Records every request and
// lets tests change what is returned.
const http = require("node:http");

const startFakeWearables = async () => {
    const state = {
        requests: [],
        // Withings
        codes: new Map(), // code -> userid
        accessTokens: new Map(), // token -> userid
        refreshTokens: new Map(), // token -> userid
        tokenCounter: 0,
        refreshCalls: 0,
        refuseRefresh: false,
        unauthorizeNextMeasure: false,
        measuregrps: [],
        activities: [],
        sleepSeries: [],
        subscriptions: [],
        revoked: [],
        // Terra
        widgetSessions: [],
        deauthenticated: [],
    };

    const issueTokens = (userid) => {
        state.tokenCounter += 1;
        const access = `withings-access-${state.tokenCounter}`;
        const refresh = `withings-refresh-${state.tokenCounter}`;
        state.accessTokens.set(access, userid);
        state.refreshTokens.set(refresh, userid);
        return { userid: Number(userid), access_token: access, refresh_token: refresh, expires_in: 10800, scope: "user.info,user.metrics,user.activity", token_type: "Bearer" };
    };

    const json = (res, status, body) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
    };

    const withings = (res, body) => json(res, 200, { status: 0, body });
    const withingsError = (res, status) => json(res, 200, { status, error: "error" });

    const handle = (req, res, raw) => {
        const url = new URL(req.url, "http://fake");
        const params = new URLSearchParams(req.headers["content-type"]?.includes("form") ? raw : "");
        state.requests.push({ method: req.method, path: url.pathname, params: Object.fromEntries(params), headers: req.headers, body: raw });

        const bearer = (req.headers.authorization || "").replace(/^Bearer /, "");
        const userid = state.accessTokens.get(bearer);

        // ---------- Withings ----------
        if (url.pathname === "/v2/oauth2") {
            if (params.get("client_id") !== process.env.WITHINGS_CLIENT_ID || params.get("client_secret") !== process.env.WITHINGS_CLIENT_SECRET) {
                return withingsError(res, 503);
            }
            if (params.get("grant_type") === "authorization_code") {
                const owner = state.codes.get(params.get("code"));
                if (!owner || params.get("redirect_uri") !== process.env.WITHINGS_REDIRECT_URI) return withingsError(res, 503);
                state.codes.delete(params.get("code"));
                return withings(res, issueTokens(owner));
            }
            if (params.get("grant_type") === "refresh_token") {
                state.refreshCalls += 1;
                const owner = state.refreshTokens.get(params.get("refresh_token"));
                if (!owner || state.refuseRefresh) return withingsError(res, 503);
                return withings(res, issueTokens(owner));
            }
            return withingsError(res, 2555);
        }

        if (["/measure", "/v2/measure", "/v2/sleep", "/notify"].includes(url.pathname)) {
            if (!userid) return withingsError(res, 401);

            if (url.pathname === "/measure" && params.get("action") === "getmeas") {
                if (state.unauthorizeNextMeasure) {
                    state.unauthorizeNextMeasure = false;
                    state.accessTokens.delete(bearer);
                    return withingsError(res, 401);
                }
                return withings(res, { updatetime: Math.floor(Date.now() / 1000), timezone: "Asia/Kolkata", measuregrps: state.measuregrps, more: 0, offset: 0 });
            }
            if (url.pathname === "/v2/measure" && params.get("action") === "getactivity") {
                return withings(res, { activities: state.activities, more: false, offset: 0 });
            }
            if (url.pathname === "/v2/sleep" && params.get("action") === "getsummary") {
                return withings(res, { series: state.sleepSeries, more: false, offset: 0 });
            }
            if (url.pathname === "/notify" && params.get("action") === "subscribe") {
                state.subscriptions.push({ userid, appli: Number(params.get("appli")), callbackurl: params.get("callbackurl") });
                return withings(res, {});
            }
            if (url.pathname === "/notify" && params.get("action") === "revoke") {
                state.revoked.push({ userid, appli: Number(params.get("appli")) });
                return withings(res, {});
            }
            return withingsError(res, 2555);
        }

        // ---------- Terra ----------
        const terraAuthorised = req.headers["dev-id"] === process.env.TERRA_DEV_ID && req.headers["x-api-key"] === process.env.TERRA_API_KEY;

        if (url.pathname === "/api/widget/session" && req.method === "POST") {
            if (!terraAuthorised) return json(res, 401, { status: "error" });
            const body = JSON.parse(raw || "{}");
            const sessionId = `session-${state.widgetSessions.length + 1}`;
            state.widgetSessions.push(body);
            return json(res, 201, { session_id: sessionId, url: `https://widget.example.test/session/${sessionId}`, status: "success", expires_in: 86400 });
        }

        if (url.pathname === "/api/v2/auth/deauthenticateUser" && req.method === "DELETE") {
            if (!terraAuthorised) return json(res, 401, { status: "error" });
            state.deauthenticated.push(url.searchParams.get("user_id"));
            return json(res, 200, { status: "success" });
        }

        return json(res, 404, { message: "not found" });
    };

    const server = http.createServer((req, res) => {
        let raw = "";
        req.on("data", (chunk) => { raw += chunk; });
        req.on("end", () => handle(req, res, raw));
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

    return {
        url: `http://127.0.0.1:${server.address().port}`,
        state,
        // A code Withings would give the browser after consent.
        authorise: (userid) => {
            const code = `code-${Math.random().toString(36).slice(2)}`;
            state.codes.set(code, String(userid));
            return code;
        },
        close: () => new Promise((resolve) => server.close(resolve)),
    };
};

module.exports = {
    startFakeWearables,
};
