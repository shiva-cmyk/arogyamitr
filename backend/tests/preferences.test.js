// User language preference: registration, PUT /api/auth/preferences, and
// the language lookups used when rendering notifications.
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const User = require("../src/modules/auth/auth.model");
const { languageFor, languagesFor, languageForPatient } = require("../src/i18n");
const {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const {
    PASSWORD,
    auth,
    unique,
    registerAndLogin,
    createAdmin,
    createHospital,
    createDoctor,
    createAmbulance,
    createDriverLogin,
} = require("./helpers/factory");

before(connectTestDatabase);
beforeEach(clearTestDatabase);
after(closeTestDatabase);

const register = (body) =>
    request(app)
        .post("/api/auth/register")
        .send({
            name: "Asha Reddy",
            email: `${unique("lang")}@example.com`,
            password: PASSWORD,
            ...body,
        });

const login = (email) => request(app).post("/api/auth/login").send({ email, password: PASSWORD });

const me = (token) => request(app).get("/api/auth/me").set(auth(token));

const setLanguage = (token, body) =>
    request(app).put("/api/auth/preferences").set(auth(token)).send(body);

describe("Registration with a preferred language", () => {
    it("stores the chosen language and returns it from register, login and /me", async () => {
        const registered = await register({ preferredLanguage: "te" });

        assert.equal(registered.status, 201, JSON.stringify(registered.body));
        assert.equal(registered.body.data.preferredLanguage, "te");

        const signedIn = await login(registered.body.data.email);
        assert.equal(signedIn.status, 200);
        assert.equal(signedIn.body.data.user.preferredLanguage, "te");

        const current = await me(signedIn.body.data.token);
        assert.equal(current.body.data.preferredLanguage, "te");
    });

    it("defaults to English", async () => {
        const registered = await register({});

        assert.equal(registered.status, 201);
        assert.equal(registered.body.data.preferredLanguage, "en");
        assert.equal((await login(registered.body.data.email)).body.data.user.preferredLanguage, "en");
    });

    it("rejects an unsupported language with a field error", async () => {
        for (const preferredLanguage of ["fr", "", "HI", 1, null]) {
            const response = await register({ preferredLanguage });

            assert.equal(response.status, 400, JSON.stringify(preferredLanguage));
            assert.equal(response.body.success, false);
            assert.match(response.body.errors.preferredLanguage, /en, hi, te/);
        }

        assert.equal(await User.countDocuments(), 0);
    });
});

describe("PUT /api/auth/preferences", () => {
    const accounts = {
        PATIENT: () => registerAndLogin("PATIENT"),
        DOCTOR: async () => createDoctor(await createHospital()),
        HOSPITAL: () => createHospital(),
        ADMIN: () => createAdmin(),
        DRIVER: async () => {
            const hospital = await createHospital();
            return createDriverLogin(hospital, await createAmbulance(hospital));
        },
    };

    for (const [role, create] of Object.entries(accounts)) {
        it(`lets a ${role} choose their language`, async () => {
            const account = await create();
            const saved = await setLanguage(account.token, { preferredLanguage: "hi" });

            assert.equal(saved.status, 200, JSON.stringify(saved.body));
            assert.equal(saved.body.success, true);
            assert.equal(saved.body.data.user.preferredLanguage, "hi");
            assert.equal(saved.body.data.user.role, role);
            assert.equal(String(saved.body.data.user.id), String(account.userId));
            assert.equal(saved.body.data.user.password, undefined);

            assert.equal((await me(account.token)).body.data.preferredLanguage, "hi");
        });
    }

    it("is returned by the next login and can be changed back", async () => {
        const account = await registerAndLogin("PATIENT");

        await setLanguage(account.token, { preferredLanguage: "te" }).expect(200);
        assert.equal((await login(account.email)).body.data.user.preferredLanguage, "te");

        await setLanguage(account.token, { preferredLanguage: "en" }).expect(200);
        assert.equal((await me(account.token)).body.data.preferredLanguage, "en");
    });

    it("rejects anything but en, hi or te", async () => {
        const account = await registerAndLogin("PATIENT");

        for (const body of [{ preferredLanguage: "fr" }, { preferredLanguage: "" }, { preferredLanguage: 7 }, {}]) {
            const response = await setLanguage(account.token, body);

            assert.equal(response.status, 400, JSON.stringify(body));
            assert.equal(response.body.message, "Validation failed");
            assert.ok(response.body.errors.preferredLanguage);
        }

        assert.equal((await me(account.token)).body.data.preferredLanguage, "en");
    });

    it("requires sign-in", async () => {
        const response = await request(app)
            .put("/api/auth/preferences")
            .send({ preferredLanguage: "hi" });

        assert.equal(response.status, 401);
    });
});

describe("Language lookups", () => {
    it("reads a user's language by id or document, defaulting to English", async () => {
        const hindi = await registerAndLogin("PATIENT", { preferredLanguage: "hi" });
        const english = await registerAndLogin("PATIENT");

        assert.equal(await languageFor(hindi.userId), "hi");
        assert.equal(await languageFor({ _id: hindi.userId }), "hi");
        assert.equal(await languageFor({ preferredLanguage: "te" }), "te");
        assert.equal(await languageFor(english.userId), "en");
        assert.equal(await languageFor(null), "en");
        assert.equal(await languageFor("64b000000000000000000000"), "en");
    });

    it("loads many recipients' languages at once", async () => {
        const hindi = await registerAndLogin("PATIENT", { preferredLanguage: "hi" });
        const telugu = await registerAndLogin("PATIENT", { preferredLanguage: "te" });
        const english = await registerAndLogin("PATIENT");

        const languages = await languagesFor([hindi.userId, telugu.userId, english.userId, null, hindi.userId]);

        assert.equal(languages.size, 3);
        assert.equal(languages.get(String(hindi.userId)), "hi");
        assert.equal(languages.get(String(telugu.userId)), "te");
        assert.equal(languages.get(String(english.userId)), "en");
    });

    it("uses the guardian's language for a dependant", async () => {
        const guardian = await registerAndLogin("PATIENT", { preferredLanguage: "te" });
        const dependantUser = await User.create({
            name: "Lakshmi",
            email: `${unique("dep")}@example.com`,
            password: "x".repeat(20),
            isActive: false,
        });

        assert.equal(await languageForPatient({ userId: dependantUser._id, managedBy: guardian.userId }), "te");
        assert.equal(await languageForPatient({ userId: dependantUser._id, managedBy: null }), "en");
        assert.equal(await languageForPatient(null), "en");
    });
});
