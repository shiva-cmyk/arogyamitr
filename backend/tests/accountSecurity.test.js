const { describe, it, before, after, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const User = require("../src/modules/auth/auth.model");
const { LoginThrottle, PasswordReset } = require("../src/modules/auth/accountSecurity.model");
const { outbox, clearOutbox } = require("../src/services/email");
const { PRIVACY_NOTICE_VERSION } = require("../src/config/privacy");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const { PASSWORD, auth, registerAndLogin } = require("./helpers/factory");

before(connectTestDatabase);
beforeEach(async () => {
    await clearTestDatabase();
    clearOutbox();
});
after(closeTestDatabase);

const NEW_PASSWORD = "N3wPassw0rd!";

const attempt = (email, password) =>
    request(app).post("/api/auth/login").send({ email, password });

const me = (token) => request(app).get("/api/auth/me").set(auth(token));

const lastEmailTo = (to, tag) =>
    [...outbox].reverse().find((message) => message.to === to && (!tag || message.tag === tag));

const resetTokenFrom = (message) => message.text.match(/#token=([A-Za-z0-9_-]+)/)[1];

describe("Account lockout", () => {
    it("locks an account for 15 minutes after 5 failed sign-ins, even with the right password", async () => {
        const user = await registerAndLogin("PATIENT");

        for (let i = 0; i < 5; i += 1) {
            assert.equal((await attempt(user.email, "Wrong12345")).status, 401);
        }

        const locked = await attempt(user.email, PASSWORD);
        assert.equal(locked.status, 429);
        assert.match(locked.body.message, /Try again in 15 minutes/);

        // Once the lock expires, the right password works and resets it.
        await LoginThrottle.updateMany({}, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
        await attempt(user.email, PASSWORD).expect(200);
        assert.equal(await LoginThrottle.countDocuments(), 0);
    });

    it("behaves identically for unknown emails, so lockout can't reveal accounts", async () => {
        const responses = [];

        for (let i = 0; i < 6; i += 1) {
            responses.push(await attempt("nobody@example.com", "Wrong12345"));
        }

        assert.deepEqual(
            responses.map((r) => r.status),
            [401, 401, 401, 401, 401, 429]
        );
        assert.equal(responses[0].body.message, "Invalid email or password");
    });

    it("a successful sign-in clears earlier failures", async () => {
        const user = await registerAndLogin("PATIENT");

        for (let i = 0; i < 4; i += 1) await attempt(user.email, "Wrong12345");
        await attempt(user.email, PASSWORD).expect(200);
        for (let i = 0; i < 4; i += 1) await attempt(user.email, "Wrong12345");

        assert.equal((await attempt(user.email, "Wrong12345")).status, 401, "5th failure since success");
        assert.equal((await attempt(user.email, PASSWORD)).status, 429, "now locked");
    });

    it("locks per account: other accounts are unaffected", async () => {
        const victim = await registerAndLogin("PATIENT");
        const other = await registerAndLogin("PATIENT");

        for (let i = 0; i < 5; i += 1) await attempt(victim.email, "Wrong12345");

        await attempt(other.email, PASSWORD).expect(200);
    });
});

describe("Password change", () => {
    it("requires the current password and signs out every other session", async () => {
        const user = await registerAndLogin("PATIENT");
        const otherDevice = await attempt(user.email, PASSWORD).expect(200);

        const wrong = await request(app)
            .put("/api/auth/password")
            .set(auth(user.token))
            .send({ currentPassword: "Wrong12345", newPassword: NEW_PASSWORD });
        assert.equal(wrong.status, 400);
        assert.ok(wrong.body.errors.currentPassword);

        const weak = await request(app)
            .put("/api/auth/password")
            .set(auth(user.token))
            .send({ currentPassword: PASSWORD, newPassword: "short" });
        assert.equal(weak.status, 400);
        assert.ok(weak.body.errors.newPassword);

        const changed = await request(app)
            .put("/api/auth/password")
            .set(auth(user.token))
            .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
            .expect(200);

        // Old sessions (both devices) are gone; this device gets a new one.
        await me(user.token).expect(401);
        await me(otherDevice.body.data.token).expect(401);
        await me(changed.body.data.token).expect(200);

        const stored = await User.findById(user.userId);
        assert.equal(stored.tokenVersion, 1);
        assert.ok(stored.passwordChangedAt);

        await attempt(user.email, PASSWORD).expect(401);
        await attempt(user.email, NEW_PASSWORD).expect(200);

        assert.ok(lastEmailTo(user.email, "password-changed"), "security email sent");
    });

    it("needs a signed-in user", async () => {
        await request(app)
            .put("/api/auth/password")
            .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
            .expect(401);
    });
});

describe("Password reset", () => {
    const requestReset = (email) =>
        request(app).post("/api/auth/password-reset/request").send({ email });

    const confirm = (token, password = NEW_PASSWORD) =>
        request(app).post("/api/auth/password-reset/confirm").send({ token, password });

    it("emails a single-use link, resets the password and signs out everywhere", async () => {
        const user = await registerAndLogin("PATIENT");

        const response = await requestReset(user.email).expect(200);
        assert.match(response.body.message, /If an account exists/);

        const email = lastEmailTo(user.email, "password-reset");
        assert.ok(email, "reset email sent");
        assert.match(email.text, /\/reset-password#token=/);
        const token = resetTokenFrom(email);

        // Only a hash is stored.
        const stored = await PasswordReset.findOne({ userId: user.userId });
        assert.notEqual(stored.tokenHash, token);
        assert.ok(stored.expiresAt - Date.now() <= 30 * 60000);
        assert.ok(stored.expiresAt - Date.now() > 29 * 60000);

        await confirm(token).expect(200);

        await me(user.token).expect(401);
        await attempt(user.email, PASSWORD).expect(401);
        await attempt(user.email, NEW_PASSWORD).expect(200);

        // Single use.
        const again = await confirm(token, "An0therPass");
        assert.equal(again.status, 400);
        await attempt(user.email, NEW_PASSWORD).expect(200);
    });

    it("answers the same for unknown emails and sends nothing", async () => {
        const user = await registerAndLogin("PATIENT");

        const known = await requestReset(user.email);
        const unknown = await requestReset("nobody@example.com");

        assert.equal(known.status, 200);
        assert.equal(unknown.status, 200);
        assert.equal(known.body.message, unknown.body.message);
        assert.equal(lastEmailTo("nobody@example.com"), undefined);
    });

    it("rejects expired links", async () => {
        const user = await registerAndLogin("PATIENT");

        await requestReset(user.email).expect(200);
        const token = resetTokenFrom(lastEmailTo(user.email, "password-reset"));

        await PasswordReset.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });

        const response = await confirm(token);
        assert.equal(response.status, 400);
        assert.match(response.body.message, /invalid or has expired/);
        await me(user.token).expect(200);
    });

    it("only the newest link works", async () => {
        const user = await registerAndLogin("PATIENT");

        await requestReset(user.email).expect(200);
        const first = resetTokenFrom(lastEmailTo(user.email, "password-reset"));
        await requestReset(user.email).expect(200);
        const second = resetTokenFrom(lastEmailTo(user.email, "password-reset"));

        assert.notEqual(first, second);
        await confirm(first).expect(400);
        await confirm(second).expect(200);
    });

    it("validates input and enforces the password policy", async () => {
        await requestReset("not-an-email").expect(400);

        const user = await registerAndLogin("PATIENT");
        await requestReset(user.email).expect(200);
        const token = resetTokenFrom(lastEmailTo(user.email, "password-reset"));

        const weak = await confirm(token, "password");
        assert.equal(weak.status, 400);
        assert.ok(weak.body.errors.password);

        await confirm("made-up-token").expect(400);
    });

    it("unlocks a locked account", async () => {
        const user = await registerAndLogin("PATIENT");
        for (let i = 0; i < 5; i += 1) await attempt(user.email, "Wrong12345");
        await attempt(user.email, PASSWORD).expect(429);

        await requestReset(user.email).expect(200);
        await confirm(resetTokenFrom(lastEmailTo(user.email, "password-reset"))).expect(200);

        await attempt(user.email, NEW_PASSWORD).expect(200);
    });
});

describe("Privacy notice consent at registration", () => {
    afterEach(() => {
        delete process.env.REQUIRE_NOTICE_ACCEPTANCE;
    });

    const register = (body) =>
        request(app)
            .post("/api/auth/register")
            .send({ name: "Asha", email: "asha@example.com", password: PASSWORD, ...body });

    it("records when and which notice version was accepted", async () => {
        const response = await register({ acceptPrivacyNotice: true }).expect(201);

        assert.equal(response.body.data.privacyNoticeVersion, PRIVACY_NOTICE_VERSION);
        const user = await User.findOne({ email: "asha@example.com" });
        assert.ok(user.consentToTermsAt);
        assert.equal(user.privacyNoticeVersion, PRIVACY_NOTICE_VERSION);
    });

    it("rejects an explicit refusal, and a missing acceptance when enforced", async () => {
        await register({ acceptPrivacyNotice: false }).expect(400);

        process.env.REQUIRE_NOTICE_ACCEPTANCE = "true";
        const response = await register({});
        assert.equal(response.status, 400);
        assert.ok(response.body.errors.acceptPrivacyNotice);
    });
});
