// Health-sync text in the patient's language. Providers and availability
// checks return i18n keys (`reasonKey`) next to an English `reason` for logs.
import { Platform } from "react-native";

const DEFAULT_PROVIDER_ID = Platform.OS === "ios" ? "HEALTHKIT" : "HEALTH_CONNECT";

// "Health Connect", "Apple Health" or "Demo data" (brand names stay as is).
export const providerName = (provider, t) =>
    t(`health:provider.${provider?.id || DEFAULT_PROVIDER_ID}`, { defaultValue: provider?.label || "" });

export const availabilityText = (availability, t) => {
    if (!availability) return "";
    if (availability.reasonKey) return t(availability.reasonKey);
    return availability.reason || "";
};
