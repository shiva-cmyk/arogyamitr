const errorHandler = (err, req, res, next) => {
    console.error("ERROR:", err);

    const statusCode = err.statusCode || 500;

    res.status(statusCode).json({
        success: false,
        message: err.message || "Internal Server Error",
        ...(err.details && { errors: err.details }),
        ...(process.env.NODE_ENV === "development" && {
            stack: err.stack,
        }),
    });
};

module.exports = {
    errorHandler,
};