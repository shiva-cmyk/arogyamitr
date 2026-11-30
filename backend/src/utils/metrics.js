// Minimal Prometheus text-format metrics, kept in process memory. Enough for
// request rates, error rates and latency percentiles per route, without a
// dependency. Each API instance exposes its own numbers; Prometheus sums
// them across instances.
const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

const requestCounts = new Map(); // "method|route|status" -> count
const latency = new Map(); // "method|route" -> { buckets[], sum, count }

// Route templates only (e.g. /api/reports/:id), never raw paths, so ids and
// personal data never become label values and cardinality stays bounded.
const recordRequest = ({ method, route, status, seconds }) => {
    const countKey = `${method}|${route}|${status}`;
    requestCounts.set(countKey, (requestCounts.get(countKey) || 0) + 1);

    const latencyKey = `${method}|${route}`;
    let entry = latency.get(latencyKey);

    if (!entry) {
        entry = { buckets: LATENCY_BUCKETS.map(() => 0), sum: 0, count: 0 };
        latency.set(latencyKey, entry);
    }

    LATENCY_BUCKETS.forEach((bound, index) => {
        if (seconds <= bound) {
            entry.buckets[index] += 1;
        }
    });
    entry.sum += seconds;
    entry.count += 1;
};

const escapeLabel = (value) =>
    String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");

const labels = (pairs) =>
    `{${Object.entries(pairs)
        .map(([key, value]) => `${key}="${escapeLabel(value)}"`)
        .join(",")}}`;

// `gauges` are values sampled at scrape time: { name: { help, value } }.
const renderMetrics = (gauges = {}) => {
    const lines = [];

    lines.push("# HELP http_requests_total HTTP requests by method, route and status.");
    lines.push("# TYPE http_requests_total counter");
    for (const [key, count] of requestCounts) {
        const [method, route, status] = key.split("|");
        lines.push(`http_requests_total${labels({ method, route, status })} ${count}`);
    }

    lines.push("# HELP http_request_duration_seconds HTTP request latency.");
    lines.push("# TYPE http_request_duration_seconds histogram");
    for (const [key, entry] of latency) {
        const [method, route] = key.split("|");
        LATENCY_BUCKETS.forEach((bound, index) => {
            lines.push(
                `http_request_duration_seconds_bucket${labels({ method, route, le: bound })} ${entry.buckets[index]}`
            );
        });
        lines.push(
            `http_request_duration_seconds_bucket${labels({ method, route, le: "+Inf" })} ${entry.count}`
        );
        lines.push(`http_request_duration_seconds_sum${labels({ method, route })} ${entry.sum}`);
        lines.push(`http_request_duration_seconds_count${labels({ method, route })} ${entry.count}`);
    }

    for (const [name, { help, value, type = "gauge" }] of Object.entries(gauges)) {
        lines.push(`# HELP ${name} ${help}`);
        lines.push(`# TYPE ${name} ${type}`);
        lines.push(`${name} ${Number.isFinite(value) ? value : "NaN"}`);
    }

    return `${lines.join("\n")}\n`;
};

const resetMetrics = () => {
    requestCounts.clear();
    latency.clear();
};

module.exports = {
    recordRequest,
    renderMetrics,
    resetMetrics,
};
