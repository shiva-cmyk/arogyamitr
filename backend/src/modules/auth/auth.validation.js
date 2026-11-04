const validateRegisterInput = (data) => {
    const errors = {};

    const { name, email, password, role, phone } = data;

    // Name
    if (!name || typeof name !== "string" || name.trim().length < 2) {
        errors.name = "Name must be at least 2 characters";
    }

    // Email
    if (!email || typeof email !== "string") {
        errors.email = "Email is required";
    } else {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailRegex.test(email.trim())) {
            errors.email = "Enter a valid email address";
        }
    }

    // Password
    if (!password || typeof password !== "string") {
        errors.password = "Password is required";
    } else if (password.length < 8) {
        errors.password = "Password must be at least 8 characters";
    } else if (password.length > 72) {
        // bcrypt ignores everything after 72 bytes.
        errors.password = "Password must be at most 72 characters";
    } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        errors.password =
            "Password must contain at least one letter and one number";
    }

    // Role
    const allowedRoles = ["PATIENT", "DOCTOR", "HOSPITAL"];

    if (role && !allowedRoles.includes(role)) {
        errors.role = "Invalid role";
    }

    // Phone - optional
    if (phone && typeof phone !== "string") {
        errors.phone = "Phone must be a string";
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

module.exports = {
    validateRegisterInput,
};


const validateLoginInput = (data) => {
    const errors = {};

    const { email, password } = data;

    if (!email || typeof email !== "string") {
        errors.email = "Email is required";
    } else {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailRegex.test(email.trim())) {
            errors.email = "Enter a valid email address";
        }
    }

    if (!password || typeof password !== "string") {
        errors.password = "Password is required";
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

module.exports = {
    validateRegisterInput,
    validateLoginInput,
};