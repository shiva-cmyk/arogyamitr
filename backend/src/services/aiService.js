const axios = require("axios");

const { normalizeLanguage } = require("../i18n");

const aiUrl = () => process.env.AI_SERVICE_URL || "http://127.0.0.1:8000";

// Shared secret so only this backend can call the AI service.
const internalHeaders = () =>
    process.env.AI_SERVICE_TOKEN
        ? { "X-Internal-Token": process.env.AI_SERVICE_TOKEN }
        : {};

const serviceError = (message, statusCode, cause) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    error.details = cause?.message;
    return error;
};

const checkAIServiceHealth = async () => {
    try {
        const response = await axios.get(`${aiUrl()}/health`, {
            timeout: 5000,
        });

        return response.data;
    } catch (error) {
        throw serviceError("AI service is currently unavailable", 503, error);
    }
};

// Sends a document for lab-value extraction. Identifiers in `redactTerms`
// are removed from the text before it reaches the model; images are sent
// only when `allowVision` is true (the patient consented). `language`
// ("en" | "hi" | "te", default "en") is the reader's preferred language for
// the plain-language explanation.
const extractLabResults = async ({ buffer, mimeType, redactTerms, allowVision, language }) => {
    try {
        const response = await axios.post(
            `${aiUrl()}/extract-lab-results`,
            {
                document_base64: buffer.toString("base64"),
                mime_type: mimeType,
                redact_terms: redactTerms,
                allow_vision: allowVision,
                language: normalizeLanguage(language),
            },
            {
                headers: internalHeaders(),
                timeout: 120000,
                maxBodyLength: 20 * 1024 * 1024,
            }
        );

        return response.data;
    } catch (error) {
        const detail = error.response?.data?.detail;

        if (error.response?.status === 422) {
            // The document itself can't be analysed (e.g. scan without
            // consent); the message is written for the patient.
            throw serviceError(detail || "This document could not be analysed", 422, error);
        }

        throw serviceError(
            "The AI service could not analyse this report right now. Please try again later.",
            503,
            error
        );
    }
};

module.exports = {
    checkAIServiceHealth,
    extractLabResults,
};
