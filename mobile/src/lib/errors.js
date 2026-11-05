// Error text in the patient's language. Errors the app writes itself carry
// an i18n key (`i18nKey`) or an ApiError `code`; server messages are shown
// as the server returned them.
import i18n from "../i18n";

const translate = (...args) => i18n.t(...args);

const CODE_KEYS = {
    network: "common:errors.network",
    sessionExpired: "common:errors.sessionExpired",
    requestFailed: "common:errors.requestFailed",
};

export const errorMessage = (error, t = translate) => {
    if (!error) return "";
    if (typeof error === "string") return error;
    if (error.i18nKey) return t(error.i18nKey);
    if (error.code && CODE_KEYS[error.code]) return t(CODE_KEYS[error.code], { status: error.status });
    return error.message || t("common:errors.unknown");
};

// An Error whose text is translated at display time. `message` stays in
// English for logs.
export const appError = (i18nKey, message, extra) => Object.assign(new Error(message || i18nKey), { i18nKey }, extra);
