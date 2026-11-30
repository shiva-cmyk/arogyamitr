import { isTransientError } from "../../api/client";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const chunk = (items, size) => {
    const chunks = [];
    for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
    return chunks;
};

// Retries `fn` on transient failures (offline, timeouts, 429, 5xx) with
// exponential backoff and jitter: ~1 s, 2 s, 4 s. Other errors (401, 400)
// are thrown at once: retrying would not help.
export const withRetry = async (
    fn,
    { retries = 3, baseDelayMs = 1000, maxDelayMs = 15000, wait = sleep, random = Math.random } = {}
) => {
    for (let attempt = 0; ; attempt += 1) {
        try {
            return await fn(attempt);
        } catch (error) {
            if (attempt >= retries || !isTransientError(error)) throw error;

            const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
            await wait(delay / 2 + random() * (delay / 2));
        }
    }
};
