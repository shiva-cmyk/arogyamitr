const { describe, it, before, after, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const request = require("supertest");

const app = require("../src/app");
const Session = require("../src/modules/auth/session.model");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const { PASSWORD, auth, registerAndLogin } = require("./helpers/factory");

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const ORIGIN = "http://localhost:5173";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const refreshCookieOf = (response) => {
    const header = (response.headers["set-cookie"] || []).find((c) =>
        /^(__Secure-)?am_refresh=/.test(c)
    );

    return header || null;
};

const tokenFromCookie = (setCookie) => setCookie.split(";")[0].split("=").slice(1).join("=");

const login = (email, { userAgent = CHROME, mobile = false } = {}) => {
    const req = request(app)
        .post("/api/auth/login")
        .set("User-Agent", userAgent)
        .send({ email, password: PASSWORD });

    return mobile ? req.set("X-Client", "mobile") : req;
};

const webLogin = async (email, options) => {
    const response = await login(email, options).expect(200);
    const cookie = refreshCookieOf(response);

    return {
        token: response.body.data.token,
        refreshToken: tokenFromCookie(cookie),
        cookie,
        response,
    };
};

const refreshWeb = (refreshToken, { origin = ORIGIN } = {}) =>
    request(app)
        .post("/api/auth/refresh")
        .set("Origin", origin)
        .set("Cookie", `am_refresh=${refreshToken}`);

const me = (token) => request(app).get("/api/auth/me").set(auth(token));

describe("Login session tokens", () => {
    afterEach(() => {
        delete process.env.COOKIE_SECURE;
    });

    it("returns a 15-minute access token with session and token-version claims", async () => {
        const user = await registerAndLogin("PATIENT");
        const claims = jwt.decode(user.token);

        assert.equal(claims.exp - claims.iat, 15 * 60);
        assert.ok(claims.sid, "session id");
        assert.ok(claims.jti, "token id");
        assert.equal(claims.tv, 0);
        assert.equal(claims.role, "PATIENT");
    });

    it("sets the refresh token as an httpOnly, SameSite=Strict cookie scoped to /api/auth", async () => {
        const user = await registerAndLogin("PATIENT");
        const { cookie, response } = await webLogin(user.email);

        assert.ok(cookie, "refresh cookie set");
        assert.match(cookie, /HttpOnly/i);
        assert.match(cookie, /SameSite=Strict/i);
        assert.match(cookie, /Path=\/api\/auth/);
        assert.doesNotMatch(cookie, /;\s*Secure/i, "not Secure over http in tests");
        assert.equal(response.body.data.refreshToken, undefined, "never in a browser's JSON");
        assert.equal(response.body.data.expiresIn, 900);
        assert.ok(response.body.data.token);
    });

    it("marks the cookie Secure (with the __Secure- prefix) when configured for production", async () => {
        const user = await registerAndLogin("PATIENT");
        process.env.COOKIE_SECURE = "true";

        const response = await login(user.email).expect(200);
        const cookie = refreshCookieOf(response);

        assert.match(cookie, /^__Secure-am_refresh=/);
        assert.match(cookie, /;\s*Secure/i);
    });

    it("stores only a hash of the refresh token", async () => {
        const user = await registerAndLogin("PATIENT");
        const { refreshToken } = await webLogin(user.email);
        const [sessionId, secret] = refreshToken.split(".");

        const raw = await Session.collection.findOne({ _id: new mongoose.Types.ObjectId(sessionId) });

        assert.ok(raw);
        assert.notEqual(raw.tokenHash, secret);
        assert.equal(JSON.stringify(raw).includes(secret), false);
    });

    it("rejects expired access tokens", async () => {
        const user = await registerAndLogin("PATIENT");
        const claims = jwt.decode(user.token);
        const expired = jwt.sign(
            { userId: claims.userId, role: claims.role, sid: claims.sid, tv: 0 },
            process.env.JWT_SECRET,
            { expiresIn: -10 }
        );

        await me(user.token).expect(200);
        const response = await me(expired);

        assert.equal(response.status, 401);
    });

    it("rejects tokens without a session (e.g. old 7-day tokens)", async () => {
        const user = await registerAndLogin("PATIENT");
        const legacy = jwt.sign(
            { userId: user.userId, role: "PATIENT" },
            process.env.JWT_SECRET,
            { expiresIn: "7d" }
        );

        await me(legacy).expect(401);
    });
});

describe("Refresh token rotation", () => {
    afterEach(() => {
        delete process.env.REFRESH_REUSE_GRACE;
    });

    it("issues a new access token and rotates the refresh cookie", async () => {
        const user = await registerAndLogin("PATIENT");
        const first = await webLogin(user.email);

        const response = await refreshWeb(first.refreshToken).expect(200);
        const rotated = refreshCookieOf(response);

        assert.ok(rotated, "new cookie");
        assert.notEqual(tokenFromCookie(rotated), first.refreshToken);
        assert.ok(response.body.data.token);
        assert.equal(response.body.data.user.email, user.email);
        await me(response.body.data.token).expect(200);
    });

    it("revokes the whole session when a rotated token is reused", async () => {
        process.env.REFRESH_REUSE_GRACE = "0";
        const user = await registerAndLogin("PATIENT");
        const first = await webLogin(user.email);

        const second = await refreshWeb(first.refreshToken).expect(200);
        const secondToken = tokenFromCookie(refreshCookieOf(second));
        const accessToken = second.body.data.token;

        // An attacker replays the stolen, already-rotated token.
        const replay = await refreshWeb(first.refreshToken);
        assert.equal(replay.status, 401);

        // The legitimate holder's newer tokens are dead too.
        await refreshWeb(secondToken).expect(401);
        await me(accessToken).expect(401);
        await me(first.token).expect(401);

        const session = await Session.findOne({ userId: user.userId, revokedReason: "REUSE_DETECTED" });
        assert.ok(session, "session marked as compromised");
    });

    it("tolerates two tabs refreshing at once (grace window) without rotating twice", async () => {
        const user = await registerAndLogin("PATIENT");
        const first = await webLogin(user.email);

        const winner = await refreshWeb(first.refreshToken).expect(200);
        const loser = await refreshWeb(first.refreshToken).expect(200);

        assert.ok(loser.body.data.token, "still gets an access token");
        assert.equal(refreshCookieOf(loser), null, "but no new refresh token");

        // The winner's token keeps working.
        await refreshWeb(tokenFromCookie(refreshCookieOf(winner))).expect(200);
    });

    it("refuses refresh without a token, with a garbage token, or from a foreign origin", async () => {
        const user = await registerAndLogin("PATIENT");
        const { refreshToken } = await webLogin(user.email);

        await request(app).post("/api/auth/refresh").expect(401);
        await refreshWeb("not-a-token").expect(401);
        await refreshWeb(`${refreshToken.split(".")[0]}.forged`).expect(401);
        await refreshWeb(refreshToken, { origin: "https://evil.example" }).expect(403);

        // A failed guess doesn't hurt the real session.
        await refreshWeb(refreshToken).expect(200);
    });

    it("supports native apps via X-Client: mobile with the token in the body", async () => {
        const user = await registerAndLogin("PATIENT");
        const loggedIn = await login(user.email, { mobile: true }).expect(200);

        assert.equal(refreshCookieOf(loggedIn), null, "no cookie for apps");
        const { refreshToken, token } = loggedIn.body.data;
        assert.ok(refreshToken);
        assert.ok(token);

        // Without the header the body token is ignored (browsers use cookies).
        await request(app).post("/api/auth/refresh").send({ refreshToken }).expect(401);

        const refreshed = await request(app)
            .post("/api/auth/refresh")
            .set("X-Client", "mobile")
            .send({ refreshToken })
            .expect(200);

        assert.ok(refreshed.body.data.refreshToken);
        assert.notEqual(refreshed.body.data.refreshToken, refreshToken);

        const sessions = await Session.find({ userId: user.userId, client: "mobile" });
        assert.equal(sessions.length, 1);
    });
});

describe("Logout and device management", () => {
    it("logout revokes this device's session and clears the cookie", async () => {
        const user = await registerAndLogin("PATIENT");
        const device = await webLogin(user.email);

        const response = await request(app)
            .post("/api/auth/logout")
            .set("Origin", ORIGIN)
            .set("Cookie", `am_refresh=${device.refreshToken}`)
            .expect(200);

        const cleared = refreshCookieOf(response);
        assert.match(cleared, /Expires=Thu, 01 Jan 1970/);

        await me(device.token).expect(401);
        await refreshWeb(device.refreshToken).expect(401);
        // The factory's own session is untouched.
        await me(user.token).expect(200);
    });

    it("logout works with just an access token (mobile app without its refresh token)", async () => {
        const user = await registerAndLogin("PATIENT");

        await request(app).post("/api/auth/logout").set(auth(user.token)).expect(200);
        await me(user.token).expect(401);
    });

    it("logout-all signs out every device", async () => {
        const user = await registerAndLogin("PATIENT");
        const laptop = await webLogin(user.email);
        const phone = await webLogin(user.email, { userAgent: IPHONE });

        const response = await request(app)
            .post("/api/auth/logout-all")
            .set(auth(laptop.token))
            .expect(200);

        assert.equal(response.body.data.revoked, 3);
        await me(user.token).expect(401);
        await me(laptop.token).expect(401);
        await me(phone.token).expect(401);
        await refreshWeb(phone.refreshToken).expect(401);
    });

    it("lists active sessions with device details and revokes one", async () => {
        const user = await registerAndLogin("PATIENT");
        const laptop = await webLogin(user.email);
        const phone = await webLogin(user.email, { userAgent: IPHONE });

        const list = await request(app)
            .get("/api/auth/sessions")
            .set(auth(laptop.token))
            .expect(200);

        assert.equal(list.body.data.length, 3);
        const current = list.body.data.find((s) => s.current);
        assert.equal(current.device, "Chrome on Windows");
        const phoneSession = list.body.data.find((s) => s.device === "Safari on iOS");
        assert.ok(phoneSession);
        assert.ok(phoneSession.createdAt && phoneSession.lastUsedAt);
        assert.equal(phoneSession.ip, undefined, "IP addresses are not listed");

        await request(app)
            .delete(`/api/auth/sessions/${phoneSession.id}`)
            .set(auth(laptop.token))
            .expect(200);

        await me(phone.token).expect(401);
        await refreshWeb(phone.refreshToken).expect(401);
        await me(laptop.token).expect(200);

        const after = await request(app).get("/api/auth/sessions").set(auth(laptop.token));
        assert.equal(after.body.data.length, 2);
    });

    it("cannot revoke another user's session", async () => {
        const alice = await registerAndLogin("PATIENT");
        const bob = await registerAndLogin("PATIENT");
        const bobSid = jwt.decode(bob.token).sid;

        await request(app)
            .delete(`/api/auth/sessions/${bobSid}`)
            .set(auth(alice.token))
            .expect(404);
        await request(app)
            .delete("/api/auth/sessions/not-an-id")
            .set(auth(alice.token))
            .expect(400);

        await me(bob.token).expect(200);
    });
});
