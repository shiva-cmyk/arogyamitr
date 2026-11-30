const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const { PASSWORD, auth, registerAndLogin } = require("./helpers/factory");

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const register = (body) =>
    request(app)
        .post("/api/auth/register")
        .send({ name: "Asha", email: "asha@example.com", ...body });

describe("Registration and login", () => {
    it("rejects weak passwords", async () => {
        for (const password of ["short1", "onlyletters", "12345678"]) {
            const response = await register({ password });

            assert.equal(response.status, 400, password);
            assert.ok(response.body.errors.password, password);
        }
    });

    it("never returns the password hash", async () => {
        const response = await register({ password: PASSWORD });

        assert.equal(response.status, 201);
        assert.equal(response.body.data.password, undefined);
    });

    it("rejects duplicate emails", async () => {
        await register({ password: PASSWORD }).expect(201);

        const response = await register({ password: PASSWORD });

        assert.equal(response.status, 409);
    });

    it("gives the same error for unknown email and wrong password", async () => {
        await register({ password: PASSWORD }).expect(201);

        const wrongPassword = await request(app)
            .post("/api/auth/login")
            .send({ email: "asha@example.com", password: "Wrong1234" });
        const unknownEmail = await request(app)
            .post("/api/auth/login")
            .send({ email: "nobody@example.com", password: "Wrong1234" });

        assert.equal(wrongPassword.status, 401);
        assert.equal(unknownEmail.status, 401);
        assert.equal(wrongPassword.body.message, unknownEmail.body.message);
    });

    it("blocks role-restricted routes for other roles", async () => {
        const patient = await registerAndLogin("PATIENT");

        const response = await request(app)
            .get("/api/emergencies/hospital/inbox")
            .set(auth(patient.token));

        assert.equal(response.status, 403);
    });
});
