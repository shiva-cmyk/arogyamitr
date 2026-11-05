// Apple HealthKit (iPhone; Apple Watch data arrives through it).
// Uses @kingstinct/react-native-healthkit, required lazily so Expo Go and
// Android never load the native module.
//
// HealthKit never says whether *read* access was granted (privacy by
// design): a denied type simply returns no samples. So "granted" here means
// "the permission sheet has been shown"; Settings explains this.
import { Linking } from "react-native";

import {
    HK_BP_DIASTOLIC,
    HK_BP_SYSTOLIC,
    HK_QUANTITY_TYPES,
    HK_READ_PERMISSIONS,
    HK_SLEEP,
    mapHealthKitDailySteps,
    mapHealthKitQuantitySamples,
    mapHealthKitSleep,
    pairBloodPressure,
} from "../mappers/healthKit";
import { ALL_VITAL_TYPES } from "../vitalTypes";

// HKAuthorizationRequestStatus.unnecessary: the user has seen the sheet.
const REQUEST_STATUS_UNNECESSARY = 2;

export const createHealthKitProvider = () => {
    const hk = () => require("@kingstinct/react-native-healthkit");

    const dateFilter = (start, end) => ({
        filter: { date: { startDate: start, endDate: end } },
        limit: 0, // all samples in the window
        ascending: true,
    });

    const getPermissions = async () => {
        let status = null;
        try {
            status = await hk().getRequestStatusForAuthorization({ toRead: HK_READ_PERMISSIONS });
        } catch {
            status = null;
        }
        const asked = status === REQUEST_STATUS_UNNECESSARY;

        return {
            granted: asked ? ALL_VITAL_TYPES : [],
            historyAccess: true,
            backgroundAccess: asked,
            readAccessIsHidden: true,
        };
    };

    return {
        id: "HEALTHKIT",
        label: "Apple Health",
        supportedTypes: ALL_VITAL_TYPES,
        backfillDays: 90,

        isAvailable: async () => {
            try {
                const available = await hk().isHealthDataAvailable();
                return available
                    ? { available: true }
                    : {
                          available: false,
                          reason: "Apple Health isn't available on this device.",
                          reasonKey: "health:availability.hkNotOnDevice",
                      };
            } catch {
                return {
                    available: false,
                    reason: "Apple Health isn't available in this build of the app.",
                    reasonKey: "health:availability.hkNotInBuild",
                };
            }
        },

        getPermissions,

        requestPermissions: async () => {
            await hk().requestAuthorization({ toRead: HK_READ_PERMISSIONS });
            return getPermissions();
        },

        readReadings: async (type, start, end) => {
            const options = dateFilter(start, end);

            if (type === "BLOOD_PRESSURE") {
                const [systolic, diastolic] = await Promise.all([
                    hk().queryQuantitySamples(HK_BP_SYSTOLIC, { ...options, unit: "mmHg" }),
                    hk().queryQuantitySamples(HK_BP_DIASTOLIC, { ...options, unit: "mmHg" }),
                ]);
                return pairBloodPressure(systolic, diastolic);
            }

            if (type === "SLEEP") {
                return mapHealthKitSleep(await hk().queryCategorySamples(HK_SLEEP, options));
            }

            const entry = HK_QUANTITY_TYPES[type];
            if (!entry || type === "STEPS") return [];

            const samples = await hk().queryQuantitySamples(entry.identifier, {
                ...options,
                unit: entry.unit,
            });
            return mapHealthKitQuantitySamples(type, samples);
        },

        // HealthKit's statistics query de-duplicates iPhone + Watch steps.
        readDailySteps: async (start, end) => {
            const statistics = await hk().queryStatisticsCollectionForQuantity(
                HK_QUANTITY_TYPES.STEPS.identifier,
                ["cumulativeSum"],
                start,
                { day: 1 },
                { filter: { date: { startDate: start, endDate: end } }, unit: "count" }
            );
            return mapHealthKitDailySteps(statistics);
        },

        // iOS has no deep link into Health's per-app settings.
        openSettings: () => Linking.openURL("x-apple-health://").catch(() => Linking.openSettings()),
    };
};
