// Tiny structured logger: one JSON object per line on stdout/stderr, so log
// shippers (CloudWatch, Loki, Datadog...) can index fields without parsing.
//
// Rules for callers (see docs/SECURITY.md):
//   - never log request bodies, tokens, passwords or medical data;
//   - identify people by userId only, never by name, email or phone.
//
// LOG_LEVEL = debug | info | warn | error | silent (default: info, and
// silent under NODE_ENV=test). LOG_FORMAT = json | pretty (default: json in
// production, pretty elsewhere).
const { AsyncLocalStorage } = require("node:async_hooks");

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

// Carries the request id (and anything else per-request) through async code.
const requestContext = new AsyncLocalStorage();

const currentLevel = () => {
    const configured = (process.env.LOG_LEVEL || "").toLowerCase();

    if (LEVELS[configured]) {
        return LEVELS[configured];
    }

    return process.env.NODE_ENV === "test" ? LEVELS.silent : LEVELS.info;
};

const isPretty = () =>
    (process.env.LOG_FORMAT ||
        (process.env.NODE_ENV === "production" ? "json" : "pretty")) === "pretty";

const serializeError = (error) =>
    error instanceof Error
        ? {
            name: error.name,
            message: error.message,
            code: error.code,
            stack: error.stack,
        }
        : error;

const write = (level, msg, fields = {}) => {
    if (LEVELS[level] < currentLevel()) {
        return;
    }

    const context = requestContext.getStore();
    const entry = {
        level,
        time: new Date().toISOString(),
        msg,
        ...(context?.requestId && { requestId: context.requestId }),
        ...fields,
    };

    if (entry.err) {
        entry.err = serializeError(entry.err);
    }

    const stream = LEVELS[level] >= LEVELS.warn ? process.stderr : process.stdout;

    if (isPretty()) {
        const { level: _l, time, msg: _m, err, ...rest } = entry;
        const extras = Object.keys(rest).length ? ` ${JSON.stringify(rest)}` : "";
        stream.write(
            `${time.slice(11, 19)} ${level.toUpperCase().padEnd(5)} ${msg}${extras}\n` +
            (err?.stack ? `${err.stack}\n` : "")
        );
        return;
    }

    stream.write(`${JSON.stringify(entry)}\n`);
};

const logger = {
    debug: (msg, fields) => write("debug", msg, fields),
    info: (msg, fields) => write("info", msg, fields),
    warn: (msg, fields) => write("warn", msg, fields),
    error: (msg, fields) => write("error", msg, fields),
};

module.exports = {
    logger,
    requestContext,
};
