// Incremental, resumable health-data sync. Platform-neutral: the provider
// reads and maps records, `upload` posts a batch to /api/vitals/batch, and
// `store` persists state between runs (AsyncStorage in the app, memory in
// tests).
//
// Per vital type we keep a cursor (the end of the last fully uploaded time
// window) and the externalIds already sent in the recent past:
//
//   - Each run re-reads from cursor - LOOKBACK, because watches often hand
//     readings to the phone hours after they were taken. Ids already sent
//     are skipped, so nothing is uploaded twice (the server also de-dups by
//     externalId).
//   - History is read in 24 h windows and the cursor moves after each one,
//     so a first 30-day backfill or an interrupted background run resumes
//     where it stopped.
//   - Steps are synced as one total per *completed* local day: a total for
//     today would change after upload, and a re-send would be ignored.
import { isTransientError } from "../../api/client";
import { addLocalDays, localDayKey, startOfLocalDay } from "../mappers/common";
import { WINDOWED_TYPES } from "../vitalTypes";
import { chunk, withRetry } from "./retry";

export const MAX_BATCH = 500; // backend limit per /vitals/batch request
export const WINDOW_MS = 24 * 60 * 60 * 1000;
export const LOOKBACK_MS = 6 * 60 * 60 * 1000;
// Sent ids are remembered a little longer than the lookback, because a
// reading's time (e.g. sleep end) can be later than the record's start.
export const SENT_ID_RETENTION_MS = LOOKBACK_MS + 36 * 60 * 60 * 1000;
export const DEFAULT_BACKFILL_DAYS = 29;

const DAY_MS = 24 * 60 * 60 * 1000;

export const emptyState = () => ({
    version: 1,
    cursors: {},
    sentIds: {},
    totals: {},
    lastRun: null,
    lastSuccessAt: null,
});

const normalizeState = (state) => ({ ...emptyState(), ...(state || {}) });

class AbortRun extends Error {
    constructor(cause) {
        super(cause.message);
        this.cause = cause;
    }
}

// Errors that make the rest of the run pointless: no network, server down,
// or the session expired.
const isFatal = (error) => isTransientError(error) || error?.status === 401;

export const pruneSentIds = (sentForType, olderThanMs) => {
    for (const [id, measuredAtMs] of Object.entries(sentForType)) {
        if (measuredAtMs < olderThanMs) delete sentForType[id];
    }
};

export const syncHealth = async ({
    provider,
    upload,
    store,
    now = () => new Date(),
    clock = () => Date.now(),
    types,
    budgetMs = Infinity,
    backfillDays = provider.backfillDays ?? DEFAULT_BACKFILL_DAYS,
    retryOptions,
    reason = "manual",
}) => {
    const state = normalizeState(await store.load());
    const startedAt = clock();
    const runAt = now();
    const nowMs = runAt.getTime();
    const backfillStartMs = nowMs - backfillDays * DAY_MS;
    const outOfTime = () => clock() - startedAt >= budgetMs;
    const syncTypes = types || provider.supportedTypes;

    const run = {
        at: runAt.toISOString(),
        reason,
        ok: true,
        complete: true,
        error: null,
        perType: {},
        alerts: [],
    };

    const statsFor = (type) =>
        (run.perType[type] ||= { read: 0, sent: 0, accepted: 0, duplicates: 0, rejected: 0, error: null });

    // Uploads fresh readings in batches of <= 500. After each batch its ids
    // are remembered and saved, so a crash between batches never re-sends.
    const uploadReadings = async (type, readings) => {
        const stats = statsFor(type);
        const sent = (state.sentIds[type] ||= {});
        const unique = new Map();

        for (const reading of readings) {
            if (!reading?.externalId || sent[reading.externalId] !== undefined) continue;
            unique.set(reading.externalId, reading);
        }

        const fresh = [...unique.values()].sort((a, b) => a.measuredAt.localeCompare(b.measuredAt));
        stats.read += readings.length;

        for (const batch of chunk(fresh, MAX_BATCH)) {
            let result;
            try {
                result = await withRetry(() => upload(batch), retryOptions);
            } catch (error) {
                if (isFatal(error)) throw new AbortRun(error);
                throw error;
            }

            // Rejected readings (failed server validation) are also marked
            // as sent: re-sending the same values would fail the same way.
            for (const reading of batch) sent[reading.externalId] = Date.parse(reading.measuredAt);

            stats.sent += batch.length;
            stats.accepted += result?.accepted || 0;
            stats.duplicates += result?.duplicates || 0;
            stats.rejected += result?.rejected?.length || 0;
            state.totals[type] = (state.totals[type] || 0) + (result?.accepted || 0);
            run.alerts.push(...(result?.alerts || []));

            await store.save(state);
        }
    };

    const syncWindowedType = async (type) => {
        const cursorMs = state.cursors[type] ? Date.parse(state.cursors[type]) : backfillStartMs;
        let start = Math.max(cursorMs - LOOKBACK_MS, backfillStartMs);

        while (start < nowMs) {
            if (outOfTime()) {
                run.complete = false;
                return;
            }

            const end = Math.min(start + WINDOW_MS, nowMs);
            const readings = await provider.readReadings(type, new Date(start), new Date(end));

            await uploadReadings(type, readings);

            state.cursors[type] = new Date(end).toISOString();
            pruneSentIds(state.sentIds[type] || {}, end - SENT_ID_RETENTION_MS);
            await store.save(state);

            start = end;
        }
    };

    // Cursor = the last completed local day already uploaded ("YYYY-MM-DD").
    const syncDailySteps = async () => {
        const todayStart = startOfLocalDay(runAt);
        const firstDay = state.cursors.STEPS
            ? addLocalDays(startOfLocalDay(`${state.cursors.STEPS}T12:00:00`), 1)
            : startOfLocalDay(backfillStartMs);

        if (firstDay >= todayStart) return;
        if (outOfTime()) {
            run.complete = false;
            return;
        }

        const readings = await provider.readDailySteps(firstDay, todayStart);
        // Only days that have ended, even if a provider returns today too.
        const complete = readings.filter((reading) => new Date(reading.measuredAt) < todayStart);

        await uploadReadings("STEPS", complete);

        state.cursors.STEPS = localDayKey(addLocalDays(todayStart, -1));
        pruneSentIds(state.sentIds.STEPS || {}, todayStart.getTime() - 60 * DAY_MS);
        await store.save(state);
    };

    try {
        for (const type of syncTypes) {
            if (outOfTime()) {
                run.complete = false;
                break;
            }

            try {
                if (type === "STEPS") await syncDailySteps();
                else if (WINDOWED_TYPES.includes(type)) await syncWindowedType(type);
            } catch (error) {
                if (error instanceof AbortRun) throw error.cause;

                // A read failure (e.g. permission revoked for one type)
                // should not stop the other types.
                statsFor(type).error = error?.message || String(error);
                run.ok = false;
            }
        }
    } catch (error) {
        run.ok = false;
        run.complete = false;
        run.error = error?.message || String(error);
        run.errorStatus = error?.status;
        // App-written errors ("network", "sessionExpired", ...) are shown
        // translated; server messages as returned.
        if (typeof error?.code === "string") run.errorCode = error.code;
    }

    state.lastRun = run;
    if (run.ok) state.lastSuccessAt = run.at;
    await store.save(state);

    return { run, state };
};
