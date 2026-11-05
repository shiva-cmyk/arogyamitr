// SMS channel adapter. The provider is chosen per send from SMS_PROVIDER:
//
//   console (default)  logs a masked line and keeps the message in an
//                      in-memory outbox (used by tests and demo mode)
//   msg91              MSG91 Flow API (DLT template with a ##message## var)
//   twilio             Twilio Programmable Messaging
//
// sendSms never throws: an SMS is a best-effort extra on top of in-app
// notifications, so a provider outage must never fail the emergency flow.
// Credentials and full phone numbers are never logged.
const axios = require("axios");

const OUTBOX_LIMIT = 200;
const REQUEST_TIMEOUT_MS = 10000;
const MAX_LENGTH = 320; // two SMS segments

const outbox = [];

// Indian numbers in international form without "+": 919876543210.
// Accepts "+91 98765 43210", "09876543210", "9876543210". Returns null when
// the number can't be a valid mobile number.
const normalizePhone = (phone) => {
    if (typeof phone !== "string" && typeof phone !== "number") {
        return null;
    }

    let digits = String(phone).replace(/\D/g, "");

    if (digits.length === 11 && digits.startsWith("0")) {
        digits = digits.slice(1);
    }

    if (digits.length === 10) {
        digits = `91${digits}`;
    }

    return digits.length >= 11 && digits.length <= 15 ? digits : null;
};

const maskPhone = (digits) =>
    digits ? `${"*".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}` : "?";

const providerError = (error) =>
    // Only the status and the provider's own message: axios errors also
    // carry the request config, which holds the credentials.
    [error.response?.status, error.response?.data?.message || error.code || error.message]
        .filter(Boolean)
        .join(" ");

// Real providers keep their own delivery logs, so the outbox holds message
// text only for the console provider (development and tests).
const record = (entry) => {
    outbox.push(
        entry.provider === "console" ? entry : { ...entry, message: undefined }
    );

    if (outbox.length > OUTBOX_LIMIT) {
        outbox.splice(0, outbox.length - OUTBOX_LIMIT);
    }
};

const providers = {
    console: async (to, message) => {
        console.log(`📱 SMS (console) to ${maskPhone(to)}: ${message}`);
        return { id: `console-${Date.now()}-${outbox.length}` };
    },

    msg91: async (to, message) => {
        const authKey = process.env.MSG91_AUTH_KEY;
        const templateId = process.env.MSG91_TEMPLATE_ID;

        if (!authKey || !templateId) {
            throw new Error("MSG91_AUTH_KEY and MSG91_TEMPLATE_ID are required");
        }

        const response = await axios.post(
            "https://control.msg91.com/api/v5/flow/",
            {
                template_id: templateId,
                short_url: "0",
                recipients: [{ mobiles: to, message }],
            },
            {
                headers: { authkey: authKey, "Content-Type": "application/json" },
                timeout: REQUEST_TIMEOUT_MS,
            }
        );

        if (response.data?.type === "error") {
            throw new Error(response.data.message || "MSG91 rejected the message");
        }

        return { id: response.data?.request_id || response.data?.message };
    },

    twilio: async (to, message) => {
        const sid = process.env.TWILIO_ACCOUNT_SID;
        const token = process.env.TWILIO_AUTH_TOKEN;
        const from = process.env.TWILIO_FROM;
        const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;

        if (!sid || !token || (!from && !messagingServiceSid)) {
            throw new Error(
                "TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM (or TWILIO_MESSAGING_SERVICE_SID) are required"
            );
        }

        const form = new URLSearchParams({ To: `+${to}`, Body: message });

        if (messagingServiceSid) {
            form.set("MessagingServiceSid", messagingServiceSid);
        } else {
            form.set("From", from);
        }

        const response = await axios.post(
            `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
            form.toString(),
            {
                auth: { username: sid, password: token },
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                timeout: REQUEST_TIMEOUT_MS,
            }
        );

        return { id: response.data?.sid };
    },
};

const activeProvider = () => {
    const name = (process.env.SMS_PROVIDER || "console").trim().toLowerCase();
    return providers[name] ? name : null;
};

// Resolves to { ok, provider, id?, error? }.
const sendSms = async (phone, text) => {
    const provider = activeProvider();
    const to = normalizePhone(phone);
    const message = String(text || "").trim().slice(0, MAX_LENGTH);
    const entry = { provider, to, message, at: new Date() };

    if (!provider) {
        console.error(`SMS not sent: unknown SMS_PROVIDER "${process.env.SMS_PROVIDER}"`);
        record({ ...entry, ok: false, error: "UNKNOWN_PROVIDER" });
        return { ok: false, provider, error: "UNKNOWN_PROVIDER" };
    }

    if (!to || !message) {
        console.warn(`SMS not sent: ${to ? "empty message" : "invalid phone number"}`);
        record({ ...entry, ok: false, error: to ? "EMPTY_MESSAGE" : "INVALID_PHONE" });
        return { ok: false, provider, error: to ? "EMPTY_MESSAGE" : "INVALID_PHONE" };
    }

    try {
        const { id } = await providers[provider](to, message);
        record({ ...entry, ok: true, id });
        return { ok: true, provider, id };
    } catch (error) {
        const reason = providerError(error);
        console.error(`SMS via ${provider} to ${maskPhone(to)} failed: ${reason}`);
        record({ ...entry, ok: false, error: reason });
        return { ok: false, provider, error: reason };
    }
};

module.exports = {
    sendSms,
    normalizePhone,
    getOutbox: () => outbox.slice(),
    clearOutbox: () => {
        outbox.length = 0;
    },
};
