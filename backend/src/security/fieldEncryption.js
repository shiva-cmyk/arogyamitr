// Field-level encryption at rest (AES-256-GCM) for the most sensitive
// free-text fields and identifiers. See docs/SECURITY.md, "Encryption".
//
// Stored format:  enc:<keyId>:<iv>:<tag>:<ciphertext>   (base64url parts)
//
// - FIELD_ENCRYPTION_KEY      current key, 32 bytes, base64.
// - FIELD_ENCRYPTION_KEY_ID   its id (default "v1"); written into every value.
// - FIELD_ENCRYPTION_OLD_KEYS retired keys still needed for reading,
//                             "v1:<base64>,v2:<base64>".
//
// Each value is bound to its field (GCM additional data = "<label>.<path>"),
// so ciphertext copied into another field or collection will not decrypt.
//
// Mongoose integration (encryptFields): a setter encrypts on assignment and
// on update queries, a getter decrypts on read, toJSON/toObject apply the
// getters, and lean queries are decrypted in post hooks. Services and API
// responses therefore see plaintext; MongoDB only ever sees ciphertext.
const crypto = require("node:crypto");

const { logger } = require("../utils/logger");

const PREFIX = "enc:";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

let keyring = null;

const decodeKey = (base64, name) => {
    const key = Buffer.from(String(base64 || "").trim(), "base64");

    if (key.length !== 32) {
        throw new Error(`${name} must be 32 bytes, base64-encoded`);
    }

    return key;
};

const loadKeyring = () => {
    const isProduction = process.env.NODE_ENV === "production";
    const currentId = (process.env.FIELD_ENCRYPTION_KEY_ID || "v1").trim();

    if (!/^[A-Za-z0-9_-]{1,16}$/.test(currentId)) {
        throw new Error("FIELD_ENCRYPTION_KEY_ID must be 1-16 letters, digits, _ or -");
    }

    const keys = new Map();

    for (const entry of (process.env.FIELD_ENCRYPTION_OLD_KEYS || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)) {
        const separator = entry.indexOf(":");
        const id = entry.slice(0, separator);
        keys.set(id, decodeKey(entry.slice(separator + 1), `FIELD_ENCRYPTION_OLD_KEYS[${id}]`));
    }

    let ephemeral = false;

    if (process.env.FIELD_ENCRYPTION_KEY) {
        keys.set(currentId, decodeKey(process.env.FIELD_ENCRYPTION_KEY, "FIELD_ENCRYPTION_KEY"));
    } else if (isProduction) {
        throw new Error(
            "FIELD_ENCRYPTION_KEY is required in production (32 random bytes, base64)"
        );
    } else {
        keys.set(currentId, crypto.randomBytes(32));
        ephemeral = true;

        if (process.env.NODE_ENV !== "test") {
            logger.warn(
                "FIELD_ENCRYPTION_KEY is not set: using a throwaway key for this process. " +
                "Encrypted fields written now become UNREADABLE after a restart. " +
                "Set FIELD_ENCRYPTION_KEY for any database you want to keep."
            );
        }
    }

    return { currentId, keys, ephemeral };
};

const getKeyring = () => {
    if (!keyring) {
        keyring = loadKeyring();
    }

    return keyring;
};

// Validates configuration at startup (production refuses to start without a
// key) instead of failing on the first encrypted write.
const assertEncryptionConfigured = () => getKeyring();

// For tests and key rotation tooling.
const resetKeyring = () => {
    keyring = null;
};

const isEncrypted = (value) => typeof value === "string" && value.startsWith(PREFIX);

const keyIdOf = (value) => (isEncrypted(value) ? value.split(":")[1] : null);

const encrypt = (plaintext, aad = "") => {
    const { currentId, keys } = getKeyring();
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv(ALGORITHM, keys.get(currentId), iv);

    cipher.setAAD(Buffer.from(aad, "utf8"));

    const ciphertext = Buffer.concat([
        cipher.update(String(plaintext), "utf8"),
        cipher.final(),
    ]);

    return [
        "enc",
        currentId,
        iv.toString("base64url"),
        cipher.getAuthTag().toString("base64url"),
        ciphertext.toString("base64url"),
    ].join(":");
};

const decrypt = (value, aad = "") => {
    if (!isEncrypted(value)) {
        return value; // plaintext written before encryption was enabled
    }

    const [, keyId, iv, tag, ciphertext] = value.split(":");
    const key = getKeyring().keys.get(keyId);

    if (!key) {
        const error = new Error(`No decryption key configured for key id "${keyId}"`);
        error.code = "FIELD_KEY_MISSING";
        throw error;
    }

    try {
        const decipher = crypto.createDecipheriv(
            ALGORITHM,
            key,
            Buffer.from(iv, "base64url")
        );
        decipher.setAAD(Buffer.from(aad, "utf8"));
        decipher.setAuthTag(Buffer.from(tag, "base64url"));

        return Buffer.concat([
            decipher.update(Buffer.from(ciphertext, "base64url")),
            decipher.final(),
        ]).toString("utf8");
    } catch (cause) {
        const error = new Error("Could not decrypt a protected field");
        error.code = "FIELD_DECRYPT_FAILED";
        error.cause = cause;
        throw error;
    }
};

// ---------- Mongoose integration ----------

const ENCRYPTED_PATHS = Symbol("encryptedPaths");

// Applies `fn` to the string value(s) at a dotted path inside a plain object,
// walking through arrays (e.g. "medicalHistory.condition").
const transformAtPath = (target, segments, fn) => {
    if (target === null || target === undefined) {
        return;
    }

    if (Array.isArray(target)) {
        target.forEach((item) => transformAtPath(item, segments, fn));
        return;
    }

    if (typeof target !== "object") {
        return;
    }

    const [head, ...rest] = segments;

    if (!(head in target)) {
        return;
    }

    if (rest.length > 0) {
        transformAtPath(target[head], rest, fn);
        return;
    }

    const value = target[head];

    if (Array.isArray(value)) {
        target[head] = value.map((item) => (typeof item === "string" ? fn(item) : item));
    } else if (typeof value === "string") {
        target[head] = fn(value);
    }
};

// Finds the SchemaTypes for a path, descending into sub-schemas (document
// arrays and single nested). Returns [{ schemaType, owner }]: the leaf in the
// sub-schema, plus the parent's own copy of the sub-path when it keeps one
// (used for dotted updates such as $set "emergencyContact.phone").
const resolveSchemaTypes = (schema, path) => {
    const segments = path.split(".");

    for (let index = 1; index < segments.length; index += 1) {
        const parent = schema.path(segments.slice(0, index).join("."));

        if (parent?.schema) {
            const found = resolveSchemaTypes(parent.schema, segments.slice(index).join("."));
            const parentCopy = schema.path(path);

            if (parentCopy && !found.some(({ schemaType }) => schemaType === parentCopy)) {
                found.push({ schemaType: parentCopy, owner: schema });
            }

            return found;
        }
    }

    const direct = schema.path(path);

    if (!direct) {
        throw new Error(`encryptFields: unknown path "${path}"`);
    }

    return [{ schemaType: direct, owner: schema }];
};

const hookSchemaType = (schemaType, aad) => {
    // Arrays of strings: encrypt each element.
    const leaf = schemaType.embeddedSchemaType || schemaType.caster || schemaType;

    if (leaf.instance !== "String") {
        throw new Error(`encryptFields: "${aad}" must be a String path`);
    }

    // Setters run last-added-first; put ours at the front so it runs after
    // trim/lowercase and encrypts the final value. Idempotent, so a path
    // reachable two ways is safe.
    leaf.setters.unshift((value) =>
        typeof value === "string" && value !== "" && !isEncrypted(value)
            ? encrypt(value, aad)
            : value
    );
    leaf.get((value) => decrypt(value, aad));

    // Validators (maxlength, enum...) must judge the plaintext, not the
    // longer ciphertext.
    for (const validator of leaf.validators) {
        const original = validator.validator;
        validator.validator = function validatePlaintext(value, ...rest) {
            return original.call(this, decrypt(value, aad), ...rest);
        };
    }
};

const withGetters = (schema, option) => {
    const existing = schema.get(option) || {};
    schema.set(option, { ...existing, getters: true, virtuals: existing.virtuals ?? false });
};

// encryptFields(schema, "patient", ["allergies", "medicalHistory.condition"])
// Call before mongoose.model(). `label` names the record type for the GCM
// additional data; never change it once data is written.
const encryptFields = (schema, label, paths) => {
    for (const path of paths) {
        const aad = `${label}.${path}`;

        for (const { schemaType, owner } of resolveSchemaTypes(schema, path)) {
            hookSchemaType(schemaType, aad);

            // Sub-documents serialise with their own schema's options.
            if (owner !== schema) {
                withGetters(owner, "toJSON");
                withGetters(owner, "toObject");
            }
        }
    }

    withGetters(schema, "toJSON");
    withGetters(schema, "toObject");

    schema[ENCRYPTED_PATHS] = paths.map((path) => ({
        path,
        segments: path.split("."),
        aad: `${label}.${path}`,
    }));

    // Lean results bypass getters; decrypt them here.
    const decryptLean = function decryptLeanResult(result) {
        if (!result || !this._mongooseOptions?.lean) {
            return;
        }

        decryptPlain(schema, result);
    };

    schema.post(
        ["find", "findOne", "findOneAndUpdate", "findOneAndDelete", "findOneAndReplace"],
        decryptLean
    );
};

// Decrypts the encrypted paths of plain object(s) of this schema in place.
const decryptPlain = (schema, docs) => {
    for (const doc of Array.isArray(docs) ? docs : [docs]) {
        for (const { segments, aad } of schema[ENCRYPTED_PATHS] || []) {
            transformAtPath(doc, segments, (value) => decrypt(value, aad));
        }
    }

    return docs;
};

// Encrypts (or re-encrypts with the current key) the paths of a plain object
// in place. Returns true when anything changed. Used by the backfill script.
const encryptPlain = (schema, doc) => {
    const { currentId } = getKeyring();
    let changed = false;

    for (const { segments, aad } of schema[ENCRYPTED_PATHS] || []) {
        transformAtPath(doc, segments, (value) => {
            if (value === "" || keyIdOf(value) === currentId) {
                return value;
            }

            changed = true;
            return encrypt(decrypt(value, aad), aad);
        });
    }

    return changed;
};

const encryptedPathsOf = (schema) =>
    (schema[ENCRYPTED_PATHS] || []).map(({ path }) => path);

module.exports = {
    encrypt,
    decrypt,
    isEncrypted,
    keyIdOf,
    encryptFields,
    encryptPlain,
    decryptPlain,
    encryptedPathsOf,
    assertEncryptionConfigured,
    resetKeyring,
};
