// File storage behind a small interface, so local disk (development) can be
// swapped for S3-compatible object storage in production (see DECISIONS D6)
// without touching callers.
const crypto = require("crypto");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");

const uploadRoot = () =>
    path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, "../../uploads"));

// Keys are random and server-generated; callers never control paths.
const KEY_PATTERN = /^[a-f0-9]{2}\/[a-f0-9]{32}\.(pdf|png|jpg)$/;

const resolveKey = (key) => {
    if (!KEY_PATTERN.test(key)) {
        throw new Error("Invalid storage key");
    }

    return path.join(uploadRoot(), key);
};

const localDiskStorage = {
    async save(buffer, extension) {
        const id = crypto.randomBytes(16).toString("hex");
        const key = `${id.slice(0, 2)}/${id}.${extension}`;
        const filePath = resolveKey(key);

        await fsp.mkdir(path.dirname(filePath), { recursive: true });
        await fsp.writeFile(filePath, buffer, { flag: "wx" });

        return key;
    },

    createReadStream(key) {
        return fs.createReadStream(resolveKey(key));
    },

    async remove(key) {
        await fsp.rm(resolveKey(key), { force: true });
    },
};

module.exports = {
    storage: localDiskStorage,
};
