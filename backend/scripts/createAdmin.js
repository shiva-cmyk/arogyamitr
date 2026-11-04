// Creates a platform ADMIN account. Admins cannot self-register via the API.
//
// Usage (PowerShell):
//   $env:ADMIN_NAME="Ops Admin"; $env:ADMIN_EMAIL="ops@example.com"; $env:ADMIN_PASSWORD="..."; npm run create-admin
// Usage (bash):
//   ADMIN_NAME="Ops Admin" ADMIN_EMAIL=ops@example.com ADMIN_PASSWORD=... npm run create-admin
require("dotenv").config();

const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const User = require("../src/modules/auth/auth.model");
const { validateRegisterInput } = require("../src/modules/auth/auth.validation");

const main = async () => {
    const name = process.env.ADMIN_NAME;
    const email = process.env.ADMIN_EMAIL;
    const password = process.env.ADMIN_PASSWORD;

    const validation = validateRegisterInput({ name, email, password });

    if (!validation.isValid) {
        console.error("❌ Invalid admin details:", validation.errors);
        process.exitCode = 1;
        return;
    }

    await mongoose.connect(process.env.MONGO_URI);

    const normalizedEmail = email.trim().toLowerCase();

    if (await User.exists({ email: normalizedEmail })) {
        console.error(`❌ A user with ${normalizedEmail} already exists.`);
        process.exitCode = 1;
        return;
    }

    await User.create({
        name: name.trim(),
        email: normalizedEmail,
        password: await bcrypt.hash(password, 12),
        role: "ADMIN",
    });

    console.log(`✅ Admin created: ${normalizedEmail}`);
};

main()
    .catch((error) => {
        console.error("❌ Failed to create admin:", error.message);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
