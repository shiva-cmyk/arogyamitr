// Copies only the allowed keys from client input, so request bodies can
// never set server-owned fields such as userId or isVerified.
const pickFields = (data, allowedFields) => {
    const picked = {};

    if (!data || typeof data !== "object") {
        return picked;
    }

    for (const field of allowedFields) {
        if (Object.prototype.hasOwnProperty.call(data, field)) {
            picked[field] = data[field];
        }
    }

    return picked;
};

module.exports = {
    pickFields,
};
