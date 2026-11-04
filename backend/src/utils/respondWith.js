// Wraps a handler that returns data into a standard 200 JSON response.
const respondWith = (handler) => async (req, res, next) => {
    try {
        res.status(200).json({ success: true, data: await handler(req) });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    respondWith,
};
