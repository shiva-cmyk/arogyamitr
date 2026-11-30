const crypto = require("node:crypto");

const { logger, requestContext } = require("../utils/logger");
const { recordRequest } = require("../utils/metrics");

// Accept a caller's id (e.g. from a load balancer) only if it is short and
// harmless; otherwise mint one.
const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,64}$/;

// Id-like path segments: ObjectIds, numbers, UUIDs and long tokens.
const ID_SEGMENT = /^([a-f0-9]{24}|\d+|[0-9a-f-]{36}|[A-Za-z0-9_-]{25,})$/i;

// A low-cardinality route label, e.g. "/api/reports/:id/file". Derived from
// the path (Express restores req.baseUrl as routers unwind, so the matched
// template is unreliable by the time an error response is written).
// Unknown routes collapse into "unmatched" so scanners can't explode it.
const routeTemplate = (req, statusCode) => {
    if (statusCode === 404 && !req.route) {
        return "unmatched";
    }

    return req.originalUrl
        .split("?")[0]
        .split("/")
        .map((segment) => (ID_SEGMENT.test(segment) ? ":id" : segment))
        .join("/");
};

// Assigns X-Request-Id, then logs one structured line and records metrics
// when the response finishes. Never logs bodies, query strings or headers.
const requestContextMiddleware = (req, res, next) => {
    const inbound = req.get("x-request-id");
    const requestId =
        inbound && SAFE_REQUEST_ID.test(inbound) ? inbound : crypto.randomUUID();
    const started = process.hrtime.bigint();

    req.id = requestId;
    res.setHeader("X-Request-Id", requestId);

    res.on("finish", () => {
        const seconds = Number(process.hrtime.bigint() - started) / 1e9;
        const route = routeTemplate(req, res.statusCode);

        recordRequest({
            method: req.method,
            route,
            status: res.statusCode,
            seconds,
        });

        if (req.originalUrl.startsWith("/api/metrics")) {
            return;
        }

        logger.info("request", {
            requestId,
            method: req.method,
            // Path only: query strings can carry personal data.
            path: req.originalUrl.split("?")[0],
            route,
            status: res.statusCode,
            latencyMs: Math.round(seconds * 1000),
            userId: req.user?.userId,
        });
    });

    requestContext.run({ requestId }, next);
};

module.exports = {
    requestContextMiddleware,
    routeTemplate,
};
