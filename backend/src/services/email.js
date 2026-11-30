// Transactional email behind one small interface.
//
// EMAIL_PROVIDER = console (default) | resend | sendgrid
//   console   logs the message (development) and keeps it in an in-memory
//             outbox (tests read it). Never use in production: links such
//             as password resets end up in the logs.
//   resend    https://resend.com     EMAIL_API_KEY
//   sendgrid  https://sendgrid.com   EMAIL_API_KEY
// EMAIL_FROM  sender, e.g. "Arogya Mitra <no-reply@arogyamitra.in>"
//
// Emails must never contain medical data; they say something happened and
// link back to the app.
const axios = require("axios");

const { logger } = require("../utils/logger");

const OUTBOX_LIMIT = 50;
const outbox = [];

const fromAddress = () =>
    process.env.EMAIL_FROM || "Arogya Mitra <no-reply@arogyamitra.local>";

const providers = {
    console: async (message) => {
        if (process.env.NODE_ENV !== "test") {
            logger.info("email (console provider, not sent)", {
                to: message.to,
                subject: message.subject,
                text: message.text,
            });
        }
    },

    resend: async (message) => {
        await axios.post(
            "https://api.resend.com/emails",
            {
                from: fromAddress(),
                to: [message.to],
                subject: message.subject,
                text: message.text,
                html: message.html,
            },
            {
                headers: { Authorization: `Bearer ${process.env.EMAIL_API_KEY}` },
                timeout: 10000,
            }
        );
    },

    sendgrid: async (message) => {
        const from = fromAddress();
        const match = from.match(/^(.*)<(.+)>$/);

        await axios.post(
            "https://api.sendgrid.com/v3/mail/send",
            {
                personalizations: [{ to: [{ email: message.to }] }],
                from: match
                    ? { name: match[1].trim(), email: match[2].trim() }
                    : { email: from },
                subject: message.subject,
                content: [
                    { type: "text/plain", value: message.text },
                    ...(message.html ? [{ type: "text/html", value: message.html }] : []),
                ],
            },
            {
                headers: { Authorization: `Bearer ${process.env.EMAIL_API_KEY}` },
                timeout: 10000,
            }
        );
    },
};

const providerName = () => (process.env.EMAIL_PROVIDER || "console").toLowerCase();

const assertEmailConfigured = () => {
    const name = providerName();

    if (!providers[name]) {
        throw new Error(`Unknown EMAIL_PROVIDER "${name}" (console | resend | sendgrid)`);
    }

    if (name !== "console" && !process.env.EMAIL_API_KEY) {
        throw new Error(`EMAIL_API_KEY is required for EMAIL_PROVIDER=${name}`);
    }

    if (name === "console" && process.env.NODE_ENV === "production") {
        logger.warn(
            "EMAIL_PROVIDER=console in production: emails (including password reset links) are only logged, never delivered"
        );
    }
};

// Sends one email. Resolves to true when the provider accepted it; never
// throws, so callers (e.g. password reset) can't leak timing or failures to
// the requester. The message is recorded in the outbox synchronously.
const sendEmail = ({ to, subject, text, html, tag }) => {
    const message = { to, subject, text, html, tag, at: new Date() };

    outbox.push(message);
    if (outbox.length > OUTBOX_LIMIT) {
        outbox.shift();
    }

    const send = providers[providerName()] || providers.console;

    return send(message).then(
        () => true,
        (error) => {
            logger.error("email delivery failed", {
                provider: providerName(),
                tag,
                status: error.response?.status,
                err: { message: error.message },
            });
            return false;
        }
    );
};

const appUrl = () =>
    (process.env.APP_URL ||
        (process.env.CLIENT_URL || "http://localhost:5173").split(",")[0]).trim().replace(/\/$/, "");

module.exports = {
    sendEmail,
    assertEmailConfigured,
    appUrl,
    // Test helpers.
    outbox,
    clearOutbox: () => outbox.splice(0, outbox.length),
};
