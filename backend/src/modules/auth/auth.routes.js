const express = require("express");

const {
    register,
    login,
    getMe,
} = require("./auth.controller");
const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

const router = express.Router();

router.post("/register", register);
router.post("/login", login);

router.get("/me", authenticate, getMe);




module.exports = router;