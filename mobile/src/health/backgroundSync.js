// Periodic background health sync (expo-background-task: WorkManager on
// Android, BGTaskScheduler on iOS).
//
// Platform limits, so this is "about every 15 minutes at best":
// - Android: WorkManager's minimum period is 15 minutes; Doze, battery saver
//   and OEM battery managers (common on Xiaomi, Oppo, Vivo, Realme phones in
//   India) delay or skip runs. Health Connect also needs the "read in
//   background" permission for reads while the app is not visible.
// - iOS: the system decides when to run (often hourly or less, more when
//   the app is used often, never after the user force-quits the app) and
//   gives about 30 seconds per run.
// Each run therefore has a time budget and resumes from its cursor next time.
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";

import { runHealthSync } from "./syncService";

export const HEALTH_SYNC_TASK = "arogya-mitra-health-sync";
const BACKGROUND_BUDGET_MS = 20000;

// Must run at module load (see index.js) so headless launches find it.
TaskManager.defineTask(HEALTH_SYNC_TASK, async () => {
    try {
        const result = await runHealthSync({ reason: "background", budgetMs: BACKGROUND_BUDGET_MS });
        return result?.error || result?.run?.ok === false
            ? BackgroundTask.BackgroundTaskResult.Failed
            : BackgroundTask.BackgroundTaskResult.Success;
    } catch {
        return BackgroundTask.BackgroundTaskResult.Failed;
    }
});

export const registerBackgroundSync = async () => {
    try {
        const status = await BackgroundTask.getStatusAsync();
        if (status !== BackgroundTask.BackgroundTaskStatus.Available) {
            return { registered: false, reason: "Background refresh is turned off for this app." };
        }

        if (!(await TaskManager.isTaskRegisteredAsync(HEALTH_SYNC_TASK))) {
            await BackgroundTask.registerTaskAsync(HEALTH_SYNC_TASK, { minimumInterval: 15 });
        }

        return { registered: true };
    } catch (error) {
        return { registered: false, reason: error?.message || "Background sync is unavailable." };
    }
};

export const unregisterBackgroundSync = async () => {
    try {
        if (await TaskManager.isTaskRegisteredAsync(HEALTH_SYNC_TASK)) {
            await BackgroundTask.unregisterTaskAsync(HEALTH_SYNC_TASK);
        }
    } catch {
        // Nothing to undo.
    }
};
