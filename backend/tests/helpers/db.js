const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

let mongoServer;

const connectTestDatabase = async () => {
    // Mongoose 9's driver rejects the older default (7.0) mongod binary.
    mongoServer = await MongoMemoryServer.create({
        binary: { version: "8.0.12" },
        // The default 10 s start-up limit is too tight on a busy Windows
        // machine (each test file starts its own mongod).
        instance: { launchTimeout: 60000 },
    });
    await mongoose.connect(mongoServer.getUri());

    // Geo queries ($near) need the 2dsphere indexes to exist.
    await Promise.all(
        Object.values(mongoose.models).map((model) => model.syncIndexes())
    );
};

const clearTestDatabase = async () => {
    const collections = Object.values(mongoose.connection.collections);

    await Promise.all(
        collections.map((collection) => collection.deleteMany({}))
    );
};

const closeTestDatabase = async () => {
    await mongoose.disconnect();

    if (mongoServer) {
        await mongoServer.stop();
    }
};

module.exports = {
    connectTestDatabase,
    clearTestDatabase,
    closeTestDatabase,
};
