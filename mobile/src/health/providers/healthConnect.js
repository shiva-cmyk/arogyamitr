// Google Health Connect (Android 8+; built into Android 14+).
// Needs a development build: the native module is not in Expo Go, so it is
// required lazily and only on Android.
import { Linking } from "react-native";

import { appError } from "../../lib/errors";
import { HC_RECORD_TYPES, mapHealthConnectDailySteps, mapHealthConnectRecords } from "../mappers/healthConnect";
import { ALL_VITAL_TYPES } from "../vitalTypes";

const SDK_AVAILABLE = 3;
const SDK_UPDATE_REQUIRED = 2;
const PAGE_SIZE = 1000;

// Without READ_HEALTH_DATA_HISTORY an app can only read data from up to
// 30 days before permission was first granted.
const DEFAULT_HISTORY_DAYS = 29;
const WITH_HISTORY_PERMISSION_DAYS = 90;

const HISTORY = { accessType: "read", recordType: "ReadHealthDataHistory" };
const BACKGROUND = { accessType: "read", recordType: "BackgroundAccessPermission" };

const READ_PERMISSIONS = Object.values(HC_RECORD_TYPES).map((recordType) => ({
    accessType: "read",
    recordType,
}));

export const createHealthConnectProvider = () => {
    const hc = () => require("react-native-health-connect");
    let initialized = false;
    let backfillDays = DEFAULT_HISTORY_DAYS;

    const init = async () => {
        if (!initialized) initialized = await hc().initialize();
        if (!initialized) throw appError("health:availability.hcStartFailed", "Health Connect could not be started on this phone.");
    };

    const getPermissions = async () => {
        await init();
        const granted = await hc().getGrantedPermissions();
        const readTypes = new Set(
            granted.filter((p) => p.accessType === "read").map((p) => p.recordType)
        );
        const historyAccess = readTypes.has(HISTORY.recordType);

        backfillDays = historyAccess ? WITH_HISTORY_PERMISSION_DAYS : DEFAULT_HISTORY_DAYS;

        return {
            granted: ALL_VITAL_TYPES.filter((type) => readTypes.has(HC_RECORD_TYPES[type])),
            historyAccess,
            backgroundAccess: readTypes.has(BACKGROUND.recordType),
        };
    };

    const readAll = async (recordType, start, end) => {
        const records = [];
        let pageToken;

        do {
            const page = await hc().readRecords(recordType, {
                timeRangeFilter: {
                    operator: "between",
                    startTime: start.toISOString(),
                    endTime: end.toISOString(),
                },
                ascendingOrder: true,
                pageSize: PAGE_SIZE,
                pageToken,
            });
            records.push(...(page.records || []));
            pageToken = page.pageToken || undefined;
        } while (pageToken);

        return records;
    };

    return {
        id: "HEALTH_CONNECT",
        label: "Health Connect",
        supportedTypes: ALL_VITAL_TYPES,
        get backfillDays() {
            return backfillDays;
        },

        isAvailable: async () => {
            try {
                const status = await hc().getSdkStatus();
                if (status === SDK_AVAILABLE) return { available: true };
                if (status === SDK_UPDATE_REQUIRED) {
                    return {
                        available: false,
                        canInstall: true,
                        reason: "Health Connect needs an update. Update it from the Play Store, then come back.",
                        reasonKey: "health:availability.hcUpdate",
                    };
                }
                return {
                    available: false,
                    canInstall: true,
                    reason: "Install Health Connect from the Play Store to sync your watch.",
                    reasonKey: "health:availability.hcInstall",
                };
            } catch {
                return {
                    available: false,
                    reason: "Health Connect isn't available in this build of the app.",
                    reasonKey: "health:availability.hcNotInBuild",
                };
            }
        },

        getPermissions,

        // History and background reads are newer permissions; older Health
        // Connect versions reject them, so fall back to the basic set.
        requestPermissions: async () => {
            await init();
            try {
                await hc().requestPermission([...READ_PERMISSIONS, HISTORY, BACKGROUND]);
            } catch {
                await hc().requestPermission(READ_PERMISSIONS);
            }
            return getPermissions();
        },

        readReadings: async (type, start, end) => {
            await init();
            const recordType = HC_RECORD_TYPES[type];
            if (!recordType) return [];
            return mapHealthConnectRecords(type, await readAll(recordType, start, end));
        },

        // Health Connect de-duplicates steps across phone and watch.
        readDailySteps: async (start, end) => {
            await init();
            const groups = await hc().aggregateGroupByPeriod({
                recordType: "Steps",
                timeRangeFilter: {
                    operator: "between",
                    startTime: start.toISOString(),
                    endTime: end.toISOString(),
                },
                timeRangeSlicer: { period: "DAYS", length: 1 },
            });
            return mapHealthConnectDailySteps(groups);
        },

        openSettings: () => {
            try {
                hc().openHealthConnectSettings();
            } catch {
                Linking.openSettings();
            }
        },

        installUrl: "market://details?id=com.google.android.apps.healthdata",
    };
};
