// Preloaded before every test file (see the "test" script in package.json).
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-jwt-secret-do-not-use-in-production";
process.env.CLIENT_URL = "http://localhost:5173";

// Uploaded files go to a throwaway folder, never the real uploads directory.
process.env.UPLOAD_DIR = require("path").join(
    require("os").tmpdir(),
    `arogya-test-uploads-${process.pid}`
);
