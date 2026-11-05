const { getOutbox } = require("../../src/services/sms");

// SMS triggers run in the background (they must never delay an SOS), so
// tests poll the console provider's outbox for the expected messages.
const waitForSms = async (predicate, { count = 1, timeoutMs = 3000 } = {}) => {
    const deadline = Date.now() + timeoutMs;

    for (;;) {
        const matches = getOutbox().filter(predicate);

        if (matches.length >= count) {
            return matches;
        }

        if (Date.now() > deadline) {
            throw new Error(
                `Expected ${count} SMS, found ${matches.length}: ${JSON.stringify(getOutbox())}`
            );
        }

        await new Promise((resolve) => setTimeout(resolve, 20));
    }
};

// Lets background triggers finish before asserting that nothing was sent.
const settle = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = {
    waitForSms,
    settle,
};
