import { ApiError } from "../src/api/client";
import { localDayKey, makeReading, mapDailySteps } from "../src/health/mappers/common";
import { generateMockReadings } from "../src/health/providers/mock";
import {
    LOOKBACK_MS,
    MAX_BATCH,
    WINDOW_MS,
    emptyState,
    syncHealth,
} from "../src/health/sync/engine";
import { chunk, withRetry } from "../src/health/sync/retry";
import { createMemoryStore } from "../src/health/sync/stateStore";

const HOUR = 60 * 60 * 1000;
const NOW = new Date("2026-11-05T06:30:00.000Z"); // 12:00 IST

const hr = (id, at, value = 72) =>
    makeReading({
        type: "HEART_RATE",
        value,
        measuredAt: at,
        kind: "WEARABLE",
        app: "HEALTH_CONNECT",
        externalId: id,
    });

// A provider backed by an in-memory list of readings, recording every read.
const fakeProvider = ({ readings = [], steps = [], failTypes = [] } = {}) => {
    const provider = {
        supportedTypes: ["HEART_RATE", "STEPS"],
        backfillDays: 2,
        reads: [],
        stepReads: [],
        readings,
        readReadings: async (type, start, end) => {
            provider.reads.push({ type, start, end });
            if (failTypes.includes(type)) throw new Error(`No permission for ${type}`);
            return provider.readings.filter(
                (r) => r.type === type && new Date(r.measuredAt) >= start && new Date(r.measuredAt) <= end
            );
        },
        readDailySteps: async (start, end) => {
            provider.stepReads.push({ start, end });
            return mapDailySteps(
                steps.filter((s) => s.start >= start && s.start < end),
                "HEALTH_CONNECT",
                "hc"
            );
        },
    };
    return provider;
};

const recordingUpload = () => {
    const upload = jest.fn(async (batch) => ({
        accepted: batch.length,
        duplicates: 0,
        rejected: [],
        alerts: [],
    }));
    return upload;
};

const sentIds = (upload) => upload.mock.calls.flatMap(([batch]) => batch.map((r) => r.externalId));

const noWait = { wait: async () => {}, random: () => 0 };

describe("sync engine: cursors", () => {
    it("backfills in 24 h windows and stores a per-type cursor", async () => {
        const provider = fakeProvider({
            readings: [
                hr("a", new Date(NOW - 40 * HOUR)),
                hr("b", new Date(NOW - 20 * HOUR)),
                hr("c", new Date(NOW - 1 * HOUR)),
            ],
        });
        const upload = recordingUpload();
        const store = createMemoryStore();

        const { run, state } = await syncHealth({
            provider,
            upload,
            store,
            types: ["HEART_RATE"],
            now: () => NOW,
        });

        expect(run.ok).toBe(true);
        expect(run.complete).toBe(true);
        expect(sentIds(upload)).toEqual(["a", "b", "c"]);
        // 2-day backfill = two 24 h windows.
        expect(provider.reads).toHaveLength(2);
        expect(provider.reads[0].start.getTime()).toBe(NOW.getTime() - 2 * 24 * HOUR);
        expect(provider.reads[1].end.getTime() - provider.reads[1].start.getTime()).toBe(WINDOW_MS);
        expect(state.cursors.HEART_RATE).toBe(NOW.toISOString());
        expect(run.perType.HEART_RATE).toMatchObject({ read: 3, sent: 3, accepted: 3 });
        expect(state.totals.HEART_RATE).toBe(3);
        expect(state.lastSuccessAt).toBe(NOW.toISOString());
        expect(store.peek().cursors.HEART_RATE).toBe(NOW.toISOString());
    });

    it("re-reads a lookback window but never re-sends what it already sent", async () => {
        const provider = fakeProvider({ readings: [hr("old", new Date(NOW - 2 * HOUR))] });
        const store = createMemoryStore();
        const first = recordingUpload();
        await syncHealth({ provider, upload: first, store, types: ["HEART_RATE"], now: () => NOW });

        // A late reading from 3 h ago arrives after the first sync.
        provider.readings.push(hr("late", new Date(NOW - 3 * HOUR)));
        provider.reads = [];
        const later = new Date(NOW.getTime() + HOUR);
        const second = recordingUpload();

        await syncHealth({ provider, upload: second, store, types: ["HEART_RATE"], now: () => later });

        expect(provider.reads[0].start.getTime()).toBe(NOW.getTime() - LOOKBACK_MS);
        expect(sentIds(second)).toEqual(["late"]);
    });

    it("sends nothing when nothing is new", async () => {
        const provider = fakeProvider({ readings: [hr("x", new Date(NOW - HOUR))] });
        const store = createMemoryStore();
        await syncHealth({ provider, upload: recordingUpload(), store, types: ["HEART_RATE"], now: () => NOW });

        const again = recordingUpload();
        await syncHealth({ provider, upload: again, store, types: ["HEART_RATE"], now: () => NOW });

        expect(again).not.toHaveBeenCalled();
    });

    it("does not advance the cursor when a window fails, and resumes later", async () => {
        const provider = fakeProvider({
            readings: [hr("a", new Date(NOW - 30 * HOUR)), hr("b", new Date(NOW - 2 * HOUR))],
        });
        const store = createMemoryStore();
        const failing = jest.fn(async () => {
            throw new ApiError(0, "offline");
        });

        const { run, state } = await syncHealth({
            provider,
            upload: failing,
            store,
            types: ["HEART_RATE"],
            now: () => NOW,
            retryOptions: { retries: 2, ...noWait },
        });

        expect(run.ok).toBe(false);
        expect(run.error).toBe("offline");
        expect(failing).toHaveBeenCalledTimes(3); // 1 try + 2 retries
        expect(state.cursors.HEART_RATE).toBeUndefined();

        const upload = recordingUpload();
        await syncHealth({ provider, upload, store, types: ["HEART_RATE"], now: () => NOW });
        expect(sentIds(upload)).toEqual(["a", "b"]);
    });

    it("stops when the time budget runs out and resumes from the cursor", async () => {
        const provider = fakeProvider({
            readings: [hr("a", new Date(NOW - 40 * HOUR)), hr("b", new Date(NOW - 2 * HOUR))],
        });
        const store = createMemoryStore();
        let fakeTime = 0;
        const upload = jest.fn(async (batch) => {
            fakeTime += 1000; // each upload "takes" 1 s
            return { accepted: batch.length, duplicates: 0, rejected: [], alerts: [] };
        });

        const { run, state } = await syncHealth({
            provider,
            upload,
            store,
            types: ["HEART_RATE"],
            now: () => NOW,
            clock: () => fakeTime,
            budgetMs: 1000,
        });

        expect(run.complete).toBe(false);
        expect(sentIds(upload)).toEqual(["a"]);
        expect(state.cursors.HEART_RATE).toBe(new Date(NOW - 24 * HOUR).toISOString());

        const resumed = recordingUpload();
        await syncHealth({ provider, upload: resumed, store, types: ["HEART_RATE"], now: () => NOW });
        expect(sentIds(resumed)).toEqual(["b"]);
    });

    it("keeps syncing other types when one type can't be read", async () => {
        const provider = fakeProvider({
            readings: [hr("a", new Date(NOW - HOUR))],
            failTypes: ["HEART_RATE"],
            steps: [{ start: new Date(2026, 10, 4), count: 5000 }],
        });
        const upload = recordingUpload();

        const { run } = await syncHealth({
            provider,
            upload,
            store: createMemoryStore(),
            types: ["HEART_RATE", "STEPS"],
            now: () => NOW,
        });

        expect(run.ok).toBe(false);
        expect(run.perType.HEART_RATE.error).toMatch(/No permission/);
        expect(sentIds(upload)).toEqual(["hc:steps:2026-11-04"]);
    });

    it("aborts the run on an expired session", async () => {
        const provider = fakeProvider({
            readings: [hr("a", new Date(NOW - HOUR))],
            steps: [{ start: new Date(2026, 10, 4), count: 5000 }],
        });
        const upload = jest.fn(async () => {
            throw new ApiError(401, "expired");
        });

        const { run } = await syncHealth({
            provider,
            upload,
            store: createMemoryStore(),
            types: ["HEART_RATE", "STEPS"],
            now: () => NOW,
        });

        expect(run.errorStatus).toBe(401);
        expect(upload).toHaveBeenCalledTimes(1);
    });
});

describe("sync engine: batching", () => {
    it("uploads at most 500 readings per request, in time order", async () => {
        const start = NOW.getTime() - 20 * HOUR;
        const readings = Array.from({ length: 1201 }, (_, i) => hr(`r${i}`, new Date(start + (1200 - i) * 60000)));
        const upload = recordingUpload();

        await syncHealth({
            provider: fakeProvider({ readings }),
            upload,
            store: createMemoryStore(),
            types: ["HEART_RATE"],
            now: () => NOW,
        });

        const sizes = upload.mock.calls.map(([batch]) => batch.length);
        expect(MAX_BATCH).toBe(500);
        expect(sizes).toEqual([500, 500, 201]);
        const times = upload.mock.calls.flatMap(([batch]) => batch.map((r) => r.measuredAt));
        expect([...times].sort()).toEqual(times);
    });

    it("never re-sends a batch that succeeded before a later batch failed", async () => {
        const start = NOW.getTime() - 20 * HOUR;
        const readings = Array.from({ length: 700 }, (_, i) => hr(`r${i}`, new Date(start + i * 60000)));
        const provider = fakeProvider({ readings });
        const store = createMemoryStore();
        let calls = 0;
        const flaky = jest.fn(async (batch) => {
            calls += 1;
            if (calls === 2) throw new ApiError(400, "bad batch");
            return { accepted: batch.length, duplicates: 0, rejected: [], alerts: [] };
        });

        await syncHealth({ provider, upload: flaky, store, types: ["HEART_RATE"], now: () => NOW });

        const retry = recordingUpload();
        await syncHealth({ provider, upload: retry, store, types: ["HEART_RATE"], now: () => NOW });

        expect(sentIds(retry)).toHaveLength(200);
        expect(sentIds(retry)[0]).toBe("r500");
    });

    it("collects alerts raised by the server", async () => {
        const upload = jest.fn(async (batch) => ({
            accepted: batch.length,
            duplicates: 0,
            rejected: [],
            alerts: [{ type: "SPO2", severity: "CRITICAL", message: "SpO2 85 %" }],
        }));

        const { run } = await syncHealth({
            provider: fakeProvider({ readings: [hr("a", new Date(NOW - HOUR))] }),
            upload,
            store: createMemoryStore(),
            types: ["HEART_RATE"],
            now: () => NOW,
        });

        expect(run.alerts).toEqual([{ type: "SPO2", severity: "CRITICAL", message: "SpO2 85 %" }]);
    });

    it("splits arrays into chunks", () => {
        expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
        expect(chunk([], 500)).toEqual([]);
    });
});

describe("sync engine: daily steps", () => {
    const steps = [
        { start: new Date(2026, 10, 3), count: 7000 },
        { start: new Date(2026, 10, 4), count: 8000 },
        { start: new Date(2026, 10, 5), count: 1200 }, // today: incomplete
    ];

    it("syncs only completed days and moves the day cursor to yesterday", async () => {
        const provider = fakeProvider({ steps });
        const upload = recordingUpload();
        const store = createMemoryStore();

        const { state } = await syncHealth({ provider, upload, store, types: ["STEPS"], now: () => NOW });

        expect(sentIds(upload)).toEqual(["hc:steps:2026-11-03", "hc:steps:2026-11-04"]);
        expect(state.cursors.STEPS).toBe("2026-11-04");
        expect(localDayKey(provider.stepReads[0].end)).toBe("2026-11-05");
    });

    it("does nothing more until the next day ends", async () => {
        const provider = fakeProvider({ steps });
        const store = createMemoryStore();
        await syncHealth({ provider, upload: recordingUpload(), store, types: ["STEPS"], now: () => NOW });

        const again = recordingUpload();
        provider.stepReads = [];
        await syncHealth({ provider, upload: again, store, types: ["STEPS"], now: () => NOW });
        expect(provider.stepReads).toHaveLength(0);
        expect(again).not.toHaveBeenCalled();

        const tomorrow = new Date(NOW.getTime() + 24 * HOUR);
        await syncHealth({ provider, upload: again, store, types: ["STEPS"], now: () => tomorrow });
        expect(sentIds(again)).toEqual(["hc:steps:2026-11-05"]);
    });
});

describe("retry", () => {
    it("retries transient errors with exponential backoff", async () => {
        const waits = [];
        let attempts = 0;
        const result = await withRetry(
            async () => {
                attempts += 1;
                if (attempts < 3) throw new ApiError(503, "busy");
                return "ok";
            },
            { retries: 3, baseDelayMs: 1000, wait: async (ms) => waits.push(ms), random: () => 1 }
        );

        expect(result).toBe("ok");
        expect(waits).toEqual([1000, 2000]);
    });

    it("does not retry client errors", async () => {
        const fn = jest.fn(async () => {
            throw new ApiError(400, "invalid");
        });
        await expect(withRetry(fn, noWait)).rejects.toThrow("invalid");
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it("gives up after the last retry", async () => {
        const fn = jest.fn(async () => {
            throw new ApiError(0, "offline");
        });
        await expect(withRetry(fn, { retries: 3, ...noWait })).rejects.toThrow("offline");
        expect(fn).toHaveBeenCalledTimes(4);
    });
});

describe("demo provider", () => {
    it("is deterministic so re-reads de-duplicate", () => {
        const start = new Date(NOW - 24 * HOUR);
        const a = generateMockReadings("BLOOD_PRESSURE", start, NOW);
        const b = generateMockReadings("BLOOD_PRESSURE", start, NOW);

        expect(a.length).toBeGreaterThan(0);
        expect(a).toEqual(b);
        expect(a[0].source.app).toBe("DEMO_MOCK");
        expect(a[0].diastolic).toBeLessThan(a[0].systolic);
    });

    it("starts from an empty state", () => {
        expect(emptyState()).toMatchObject({ cursors: {}, sentIds: {}, totals: {} });
    });
});
