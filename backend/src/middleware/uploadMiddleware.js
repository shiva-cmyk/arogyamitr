const multer = require("multer");

const MAX_FILE_BYTES = 10 * 1024 * 1024;

// Identify files by their first bytes, never by the client's name or
// Content-Type, which are trivially spoofed.
const SIGNATURES = [
    { type: "application/pdf", extension: "pdf", bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
    { type: "image/png", extension: "png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
    { type: "image/jpeg", extension: "jpg", bytes: [0xff, 0xd8, 0xff] },
];

const detectFileType = (buffer) =>
    SIGNATURES.find(({ bytes }) =>
        bytes.every((byte, index) => buffer[index] === byte)
    ) || null;

const singleFile = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 20 },
}).single("file");

// Accepts one "file" field (PDF, PNG or JPEG, up to 10 MB) and sets
// req.detectedFileType.
const uploadSingleMedicalFile = (req, res, next) => {
    singleFile(req, res, (error) => {
        if (error) {
            const message =
                error.code === "LIMIT_FILE_SIZE"
                    ? "File is too large (maximum 10 MB)"
                    : "Invalid upload";

            return res.status(400).json({ success: false, message });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "A file is required in the 'file' field",
            });
        }

        const fileType = detectFileType(req.file.buffer);

        if (!fileType) {
            return res.status(415).json({
                success: false,
                message: "Only PDF, PNG and JPEG files are accepted",
            });
        }

        req.detectedFileType = fileType;
        next();
    });
};

module.exports = {
    MAX_FILE_BYTES,
    detectFileType,
    uploadSingleMedicalFile,
};
