const { SUPPORTED_LANGUAGES } = require("../../i18n");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const result = (errors) => ({
    isValid: Object.keys(errors).length === 0,
    errors,
});

// Returns an error message, or null when the password is acceptable.
const passwordProblem = (password) => {
    if (!password || typeof password !== "string") {
        return "Password is required";
    }

    if (password.length < 8) {
        return "Password must be at least 8 characters";
    }

    if (password.length > 72) {
        // bcrypt ignores everything after 72 bytes.
        return "Password must be at most 72 characters";
    }

    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        return "Password must contain at least one letter and one number";
    }

    return null;
};

const emailProblem = (email) => {
    if (!email || typeof email !== "string") {
        return "Email is required";
    }

    if (!EMAIL_PATTERN.test(email.trim())) {
        return "Enter a valid email address";
    }

    return null;
};

const LANGUAGE_ERROR = `Language must be one of: ${SUPPORTED_LANGUAGES.join(", ")}`;

const languageProblem = (value) =>
    typeof value === "string" && SUPPORTED_LANGUAGES.includes(value) ? null : LANGUAGE_ERROR;

const validateRegisterInput = (data, { requireNotice = false } = {}) => {
    const errors = {};

    const { name, email, password, role, phone, acceptPrivacyNotice, preferredLanguage } = data;

    // Language - optional, English by default
    if (preferredLanguage !== undefined) {
        const languageError = languageProblem(preferredLanguage);
        if (languageError) {
            errors.preferredLanguage = languageError;
        }
    }

    // Name
    if (!name || typeof name !== "string" || name.trim().length < 2) {
        errors.name = "Name must be at least 2 characters";
    }

    const emailError = emailProblem(email);
    if (emailError) {
        errors.email = emailError;
    }

    const passwordError = passwordProblem(password);
    if (passwordError) {
        errors.password = passwordError;
    }

    // Role
    const allowedRoles = ["PATIENT", "DOCTOR", "HOSPITAL"];

    if (role && !allowedRoles.includes(role)) {
        errors.role = "Invalid role";
    }

    // Phone - optional
    if (phone && typeof phone !== "string") {
        errors.phone = "Phone must be a string";
    }

    // DPDP: consent to the privacy notice must be an affirmative act.
    if (
        acceptPrivacyNotice === false ||
        (acceptPrivacyNotice !== undefined && acceptPrivacyNotice !== true) ||
        (requireNotice && acceptPrivacyNotice !== true)
    ) {
        errors.acceptPrivacyNotice =
            "Please read and accept the privacy notice to create an account";
    }

    return result(errors);
};

const validateLoginInput = (data) => {
    const errors = {};

    const { email, password } = data;

    const emailError = emailProblem(email);
    if (emailError) {
        errors.email = emailError;
    }

    if (!password || typeof password !== "string") {
        errors.password = "Password is required";
    }

    return result(errors);
};

const validatePasswordChange = (data) => {
    const errors = {};

    if (!data.currentPassword || typeof data.currentPassword !== "string") {
        errors.currentPassword = "Enter your current password";
    }

    const passwordError = passwordProblem(data.newPassword);
    if (passwordError) {
        errors.newPassword = passwordError;
    } else if (data.newPassword === data.currentPassword) {
        errors.newPassword = "Choose a password different from your current one";
    }

    return result(errors);
};

const validatePreferences = (data = {}) => {
    const errors = {};
    const languageError = languageProblem(data?.preferredLanguage);

    if (languageError) {
        errors.preferredLanguage = languageError;
    }

    return result(errors);
};

const validateResetRequest = (data) => {
    const errors = {};
    const emailError = emailProblem(data.email);

    if (emailError) {
        errors.email = emailError;
    }

    return result(errors);
};

const validateResetConfirm = (data) => {
    const errors = {};

    if (!data.token || typeof data.token !== "string" || data.token.length > 200) {
        errors.token = "The reset link is incomplete. Open it again from your email.";
    }

    const passwordError = passwordProblem(data.password);
    if (passwordError) {
        errors.password = passwordError;
    }

    return result(errors);
};

module.exports = {
    passwordProblem,
    validateRegisterInput,
    validateLoginInput,
    validatePasswordChange,
    validatePreferences,
    validateResetRequest,
    validateResetConfirm,
};
