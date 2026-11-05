// Native modules are not available under Jest.
jest.mock("@react-native-async-storage/async-storage", () =>
    require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);

// Tests run with an English (India) phone, so i18n starts in English.
jest.mock("expo-localization", () => ({
    getLocales: () => [{ languageCode: "en", languageTag: "en-IN", regionCode: "IN" }],
    getCalendars: () => [{ timeZone: "Asia/Kolkata" }],
    useLocales: () => [{ languageCode: "en", languageTag: "en-IN", regionCode: "IN" }],
}));
