const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/app");
const {
    connectTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");

before(connectTestDatabase);
after(closeTestDatabase);

describe("GET /api/health", () => {
    it("reports the API is running", async () => {
        const response = await request(app).get("/api/health");

        assert.equal(response.status, 200);
        assert.equal(response.body.success, true);
    });

    it("returns 404 JSON for unknown routes", async () => {
        const response = await request(app).get("/api/does-not-exist");

        assert.equal(response.status, 404);
        assert.equal(response.body.success, false);
    });
});
