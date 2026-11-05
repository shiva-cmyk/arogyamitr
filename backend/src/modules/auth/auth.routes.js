const express = require("express");

const {
    register,
    login,
    refresh,
    logout,
    logoutAll,
    getSessions,
    deleteSession,
    updatePassword,
    passwordResetRequest,
    passwordResetConfirm,
    getMe,
    putPreferences,
} = require("./auth.controller");
const { authenticate, optionalAuthenticate } = require("../../middleware/authMiddleware");

const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.post("/refresh", refresh);
router.post("/logout", optionalAuthenticate, logout);
router.post("/logout-all", authenticate, logoutAll);

router.get("/sessions", authenticate, getSessions);
router.delete("/sessions/:id", authenticate, deleteSession);

router.put("/password", authenticate, updatePassword);
router.post("/password-reset/request", passwordResetRequest);
router.post("/password-reset/confirm", passwordResetConfirm);

router.get("/me", authenticate, getMe);
router.put("/preferences", authenticate, putPreferences); // any role; general API rate limit

module.exports = router;
