const { describe, it, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const request = require("supertest");

const app = require("../src/app");
const { resetMetrics } = require("../src/utils/metrics");
const { logger } = require("../src/utils/logger");
const {
    connectTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");
const { auth, registerAndLogin } = require("./helpers/factory");

before(connectTestDatabase);
after(closeTestDatabase);

describe("Request ids", () => {
    it("adds an X-Request-Id to every response", async () => {
        const response = await request(app).get("/api/health").expect(200);

        assert.match(response.headers["x-request-id"], /^[0-9a-f-]{36}$/);
    });

    it("echoes a safe inbound id and replaces an unsafe one", async () => {
        const kept = await request(app).get("/api/health").set("X-Request-Id", "lb-1234.abc");
        assert.equal(kept.headers["x-request-id"], "lb-1234.abc");

        const replaced = await request(app)
            .get("/api/health")
            .set("X-Request-Id", "<script>alert(1)</script>");
        assert.notEqual(replaced.headers["x-request-id"], "<script>alert(1)</script>");
        assert.match(replaced.headers["x-request-id"], /^[0-9a-f-]{36}$/);
    });
});

describe("Structured request logs", () => {
    const saved = { level: process.env.LOG_LEVEL, format: process.env.LOG_FORMAT };

    afterEach(() => {
        process.env.LOG_LEVEL = saved.level ?? "";
        process.env.LOG_FORMAT = saved.format ?? "";
        if (!saved.level) delete process.env.LOG_LEVEL;
        if (!saved.format) delete process.env.LOG_FORMAT;
    });

    it("logs one JSON line per request without bodies, tokens or query strings", async () => {
        const user = await registerAndLogin("PATIENT");
        process.env.LOG_LEVEL = "info";
        process.env.LOG_FORMAT = "json";

        const lines = [];
        const original = process.stdout.write.bind(process.stdout);
        process.stdout.write = (chunk, ...rest) => {
            if (String(chunk).startsWith("{")) {
                lines.push(String(chunk));
                return true;
            }
            return original(chunk, ...rest);
        };

        try {
            await request(app)
                .put("/api/patients/profile?email=asha@example.com")
                .set(auth(user.token))
                .set("X-Request-Id", "req-log-test")
                .send({ allergies: ["Penicillin"] });
            // The log is written on "finish"; let it flush.
            await new Promise((resolve) => setImmediate(resolve));
        } finally {
            process.stdout.write = original;
        }

        const entry = lines.map((line) => JSON.parse(line)).find((e) => e.requestId === "req-log-test");

        assert.ok(entry, "request logged");
        assert.equal(entry.level, "info");
        assert.equal(entry.method, "PUT");
        assert.equal(entry.path, "/api/patients/profile");
        assert.equal(typeof entry.status, "number");
        assert.equal(typeof entry.latencyMs, "number");
        assert.equal(entry.userId, user.userId);

        const text = lines.join("");
        assert.equal(text.includes("Penicillin"), false, "no body");
        assert.equal(text.includes(user.token), false, "no token");
        assert.equal(text.includes("asha@example.com"), false, "no query string");
    });

    it("is silent under tests by default", () => {
        delete process.env.LOG_LEVEL;
        const original = process.stdout.write;
        let wrote = false;
        process.stdout.write = () => {
            wrote = true;
            return true;
        };
        try {
            logger.info("should not appear");
        } finally {
            process.stdout.write = original;
        }
        assert.equal(wrote, false);
    });
});

describe("Security headers", () => {
    it("sends a locked-down CSP, no-store caching and a Permissions-Policy on API responses", async () => {
        const response = await request(app).get("/api/health");

        assert.match(response.headers["content-security-policy"], /default-src 'none'/);
        assert.match(response.headers["content-security-policy"], /frame-ancestors 'none'/);
        assert.equal(response.headers["cache-control"], "no-store");
        assert.match(response.headers["permissions-policy"], /camera=\(\)/);
        assert.equal(response.headers["x-content-type-options"], "nosniff");
        assert.equal(response.headers["x-powered-by"], undefined);
    });
});

describe("Readiness", () => {
    let aiServer;
    const savedUrl = process.env.AI_SERVICE_URL;

    afterEach(async () => {
        process.env.AI_SERVICE_URL = savedUrl ?? "";
        if (!savedUrl) delete process.env.AI_SERVICE_URL;
        if (aiServer) {
            await new Promise((resolve) => aiServer.close(resolve));
            aiServer = null;
        }
    });

    it("is ready when the database and AI service respond", async () => {
        aiServer = http.createServer((req, res) => {
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ status: "healthy" }));
        });
        await new Promise((resolve) => aiServer.listen(0, resolve));
        process.env.AI_SERVICE_URL = `http://127.0.0.1:${aiServer.address().port}`;

        const response = await request(app).get("/api/health/ready").expect(200);

        assert.equal(response.body.data.status, "ok");
        assert.equal(response.body.data.checks.database.status, "ok");
        assert.equal(response.body.data.checks.aiService.status, "ok");
    });

    it("reports degraded (still 200) when only the AI service is unreachable", async () => {
        process.env.AI_SERVICE_URL = "http://127.0.0.1:9";

        const response = await request(app).get("/api/health/ready").expect(200);

        assert.equal(response.body.data.status, "degraded");
        assert.equal(response.body.data.checks.database.status, "ok");
        assert.equal(response.body.data.checks.aiService.status, "degraded");
    });
});

describe("Prometheus metrics", () => {
    const saved = process.env.METRICS_TOKEN;

    afterEach(() => {
        if (saved === undefined) delete process.env.METRICS_TOKEN;
        else process.env.METRICS_TOKEN = saved;
    });

    it("is disabled without METRICS_TOKEN and requires the token when set", async () => {
        delete process.env.METRICS_TOKEN;
        await request(app).get("/api/metrics").expect(404);

        process.env.METRICS_TOKEN = "scrape-secret-123";
        await request(app).get("/api/metrics").expect(401);
        await request(app).get("/api/metrics").set("Authorization", "Bearer wrong").expect(401);
    });

    it("exposes request counts by route and status, latency histograms and gauges", async () => {
        process.env.METRICS_TOKEN = "scrape-secret-123";
        resetMetrics();

        await request(app).get("/api/health");
        await request(app).get("/api/doctors/507f1f77bcf86cd799439011");
        await request(app).get("/api/no-such-route/abc");

        const response = await request(app)
            .get("/api/metrics")
            .set("Authorization", "Bearer scrape-secret-123")
            .expect(200);

        assert.match(response.headers["content-type"], /^text\/plain/);
        assert.match(response.headers["content-type"], /version=0\.0\.4/);
        const text = response.text;

        assert.match(text, /http_requests_total\{method="GET",route="\/api\/health",status="200"\} 1/);
        // Ids collapse into a template, so labels never carry identifiers.
        assert.match(text, /route="\/api\/doctors\/:id"/);
        assert.equal(text.includes("507f1f77bcf86cd799439011"), false);
        assert.match(text, /route="unmatched",status="404"/);
        assert.equal(text.includes("no-such-route"), false);
        assert.match(text, /http_request_duration_seconds_bucket\{method="GET",route="\/api\/health",le="0\.1"\} 1/);
        assert.match(text, /http_request_duration_seconds_count\{method="GET",route="\/api\/health"\} 1/);
        assert.match(text, /socket_connections_active 0/);
        assert.match(text, /emergencies_open \d+/);
        assert.match(text, /mongodb_connected 1/);
    });
});
