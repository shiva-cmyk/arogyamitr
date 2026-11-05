// The app's language controller, wired to AsyncStorage and the API.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { endpoints } from "../api";
import i18n, { deviceLocales } from "./index";
import { createLanguageSync } from "./languageSync";

export const appLanguage = createLanguageSync({
    i18n,
    storage: AsyncStorage,
    savePreference: async (preferredLanguage) => (await endpoints.updatePreferences({ preferredLanguage }))?.user,
});

// Applies the saved choice (else the phone's language) once at start-up.
let restoring = null;
export const restoreLanguage = () => (restoring ||= appLanguage.restore(deviceLocales()));
