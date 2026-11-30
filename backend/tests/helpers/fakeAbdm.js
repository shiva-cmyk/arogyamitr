// A stand-in for the ABDM gateway and ABHA v3 APIs, for tests. It serves
// every path on one port (point ABDM_BASE_URL at it), decrypts what our
// client encrypts with its own RSA key, and records what it was asked.
const crypto = require("crypto");
const http = require("http");

const OTP = "123456";

const ACCOUNTS = [
    {
        ABHANumber: "91-1111-2222-3333",
        preferredAbhaAddress: "asha.reddy@sbx",
        name: "Asha Reddy",
        gender: "F",
        dateOfBirth: "14-06-1979",
    },
    {
        // Same person, name spelled differently.
        ABHANumber: "91-2222-3333-4444",
        preferredAbhaAddress: "ashwini@sbx",
        firstName: "Ashwini",
        lastName: "Rao",
        gender: "F",
        yearOfBirth: "1979",
        monthOfBirth: "6",
        dayOfBirth: "14",
    },
    {
        // A different person.
        ABHANumber: "91-4444-5555-6666",
        preferredAbhaAddress: "someone@sbx",
        name: "Someone Else",
        gender: "M",
        yearOfBirth: "1990",
    },
];

const startFakeAbdm = async ({ clientId = "test-client", clientSecret = "test-secret", expiresIn = 1200 } = {}) => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const state = {
        sessionRequests: 0,
        certificateRequests: 0,
        tokenCounter: 0,
        validTokens: new Set(),
        transactions: new Map(), // txnId -> account
        userTokens: new Map(), // X-token -> account
        requests: [], // { method, path, headers }
        rejectNextWith401: false,
        failNextWith500: false,
    };

    const decrypt = (value) =>
        crypto
            .privateDecrypt(
                { key: privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha1" },
                Buffer.from(value, "base64")
            )
            .toString("utf8");

    const send = (res, status, body) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
    };

    const authorised = (req) => {
        const token = (req.headers.authorization || "").replace(/^Bearer /, "");
        return state.validTokens.has(token);
    };

    const findAccount = (loginHint, loginId) =>
        ACCOUNTS.find((a) =>
            loginHint === "abha-number" ? a.ABHANumber === loginId : a.preferredAbhaAddress === loginId
        );

    const handle = (req, res, body) => {
        const path = req.url.split("?")[0];
        state.requests.push({ method: req.method, path, headers: req.headers, body });

        if (path === "/api/hiecm/gateway/v3/sessions" && req.method === "POST") {
            state.sessionRequests += 1;
            if (body.clientId !== clientId || body.clientSecret !== clientSecret || body.grantType !== "client_credentials") {
                return send(res, 401, { code: "ABDM-1001", message: "Invalid credentials" });
            }
            if (!req.headers["request-id"] || !req.headers.timestamp || !req.headers["x-cm-id"]) {
                return send(res, 400, { message: "Missing headers" });
            }
            state.tokenCounter += 1;
            const token = `gateway-token-${state.tokenCounter}`;
            state.validTokens.add(token);
            return send(res, 200, { accessToken: token, expiresIn, tokenType: "bearer" });
        }

        if (!authorised(req)) return send(res, 401, { message: "Unauthorized" });

        if (state.rejectNextWith401) {
            state.rejectNextWith401 = false;
            state.validTokens.clear();
            return send(res, 401, { message: "Token expired" });
        }

        if (state.failNextWith500) {
            state.failNextWith500 = false;
            return send(res, 500, { message: "Internal error" });
        }

        if (path === "/abha/api/v3/profile/public/certificate" && req.method === "GET") {
            state.certificateRequests += 1;
            const der = publicKey.export({ type: "spki", format: "der" });
            return send(res, 200, { publicKey: der.toString("base64"), encryptionAlgorithm: "RSA/ECB/OAEPWithSHA-1AndMGF1Padding" });
        }

        const requestPaths = {
            "/abha/api/v3/profile/login/request/otp": "abha-number",
            "/abha/api/v3/phr/web/login/abha/request/otp": "abha-address",
        };

        if (requestPaths[path] && req.method === "POST") {
            const loginHint = requestPaths[path];
            if (body.loginHint !== loginHint) return send(res, 400, { message: "Bad loginHint" });
            let loginId;
            try {
                loginId = decrypt(body.loginId);
            } catch {
                return send(res, 400, { message: "Could not decrypt loginId" });
            }
            const account = findAccount(loginHint, loginId);
            if (!account) return send(res, 400, { message: "ABHA not found" });
            const txnId = crypto.randomUUID();
            state.transactions.set(txnId, { account, scope: body.scope, otpSystem: body.otpSystem });
            return send(res, 200, { txnId, message: "OTP sent to Aadhaar registered mobile number ending with ******3210" });
        }

        const verifyPaths = {
            "/abha/api/v3/profile/login/verify": "abha-number",
            "/abha/api/v3/phr/web/login/abha/verify": "abha-address",
        };

        if (verifyPaths[path] && req.method === "POST") {
            const otp = body.authData?.otp;
            const txn = state.transactions.get(otp?.txnId);
            if (!txn) return send(res, 400, { message: "Invalid transaction" });
            if (decrypt(otp.otpValue) !== OTP) return send(res, 400, { code: "ABDM-1204", message: "Invalid OTP" });
            const token = `user-token-${crypto.randomUUID()}`;
            state.userTokens.set(token, txn.account);
            return verifyPaths[path] === "abha-number"
                ? send(res, 200, { authResult: "success", token, accounts: [{ ABHANumber: txn.account.ABHANumber }] })
                : send(res, 200, { authResult: "success", tokens: { token } });
        }

        const profilePaths = ["/abha/api/v3/profile/account", "/abha/api/v3/phr/web/login/profile/abha-profile"];

        if (profilePaths.includes(path) && req.method === "GET") {
            const account = state.userTokens.get((req.headers["x-token"] || "").replace(/^Bearer /, ""));
            if (!account) return send(res, 401, { message: "Invalid X-token" });
            return send(res, 200, account);
        }

        return send(res, 404, { message: "Not found" });
    };

    const server = http.createServer((req, res) => {
        let raw = "";
        req.on("data", (chunk) => { raw += chunk; });
        req.on("end", () => {
            let body = {};
            try {
                body = raw ? JSON.parse(raw) : {};
            } catch {
                // leave empty
            }
            handle(req, res, body);
        });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

    return {
        url: `http://127.0.0.1:${server.address().port}`,
        state,
        decrypt,
        close: () => new Promise((resolve) => server.close(resolve)),
    };
};

module.exports = {
    OTP,
    ACCOUNTS,
    startFakeAbdm,
};
