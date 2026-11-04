const errorHandler = (err, req, res, next) => {
    const statusCode = err.statusCode || err.status || 500;

    // Errors we raise on purpose (statusCode set, or an `expose`d client
    // error from Express middleware) carry a message written for users.
    // Anything else is unexpected: logged in full, but never described to
    // the client, since messages and stack traces can reveal internals.
    const intentional = err.statusCode !== undefined || err.expose === true;

    if (!intentional || statusCode >= 500) {
        console.error("ERROR:", err);
    }

    res.status(statusCode).json({
        success: false,
        message: intentional
            ? err.message || "Request failed"
            : "Something went wrong on our side. Please try again.",
        ...(intentional && err.details && { errors: err.details }),
    });
};

module.exports = {
    errorHandler,
};
