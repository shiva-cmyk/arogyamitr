const mongoose = require("mongoose");

const { logger } = require("../utils/logger");

const connectDatabase = async () => {
    try {
        const connection = await mongoose.connect(process.env.MONGO_URI);

        logger.info("MongoDB connected", { host: connection.connection.host });
    } catch (error) {
        logger.error("MongoDB connection failed", { err: { message: error.message } });
        process.exit(1);
    }
};

module.exports = connectDatabase;
