// All translations ship in the bundle: they are small, and the app (and SOS
// in particular) must work offline in every language.
export const resources = {
    en: {
        common: require("./en/common.json"),
        auth: require("./en/auth.json"),
        sos: require("./en/sos.json"),
        home: require("./en/home.json"),
        health: require("./en/health.json"),
        care: require("./en/care.json"),
        settings: require("./en/settings.json"),
    },
    hi: {
        common: require("./hi/common.json"),
        auth: require("./hi/auth.json"),
        sos: require("./hi/sos.json"),
        home: require("./hi/home.json"),
        health: require("./hi/health.json"),
        care: require("./hi/care.json"),
        settings: require("./hi/settings.json"),
    },
    te: {
        common: require("./te/common.json"),
        auth: require("./te/auth.json"),
        sos: require("./te/sos.json"),
        home: require("./te/home.json"),
        health: require("./te/health.json"),
        care: require("./te/care.json"),
        settings: require("./te/settings.json"),
    },
};
