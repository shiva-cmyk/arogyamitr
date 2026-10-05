const { validateRegisterInput } = require("./auth.validation");
const { registerUser } = require("./auth.service");

const register = async (req, res, next) => {
    try {
        // Validate request body
        const validation = validateRegisterInput(req.body);

        if (!validation.isValid) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validation.errors,
            });
        }

        // Register user
        const user = await registerUser(req.body);

        return res.status(201).json({
            success: true,
            message: "User registered successfully",
            data: user,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    register,
};