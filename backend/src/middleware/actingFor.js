const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const Patient = require("../modules/patients/patient.model");

const HEADER = "x-acting-for";

// The single place that decides whose record a patient-area request is
// about. A guardian sends `X-Acting-For: <dependant patientId>`; if the
// signed-in PATIENT manages that dependant, the request is resolved for
// the dependant. `authenticate` then presents the dependant as req.user
// (req.user.actorUserId keeps the guardian), so the existing
// "Patient.findOne({ userId })" services work unchanged.
//
// Mounted only on the routers listed in app.js (ACTING_FOR_ROUTES); every
// other endpoint ignores the header and always acts for the signed-in user.
const actingFor = async (req, res, next) => {
    const target = req.get(HEADER);

    if (!target) return next();

    const authHeader = req.headers.authorization || "";
    let decoded;

    try {
        decoded = jwt.verify(authHeader.replace(/^Bearer /, ""), process.env.JWT_SECRET);
    } catch {
        // No valid session: let `authenticate` give its usual 401.
        return next();
    }

    // Only patient accounts can be guardians.
    if (decoded.role !== "PATIENT") return next();

    if (!mongoose.Types.ObjectId.isValid(target)) {
        return res.status(400).json({ success: false, message: "Invalid X-Acting-For patient id" });
    }

    try {
        const dependant = await Patient.findOne({ _id: target, managedBy: decoded.userId })
            .select("userId managedBy")
            .lean();

        if (!dependant) {
            return res.status(403).json({
                success: false,
                message: "You can only act for family members whose profiles you manage",
            });
        }

        req.actingFor = {
            patientId: String(dependant._id),
            userId: String(dependant.userId),
            guardianUserId: String(decoded.userId),
        };

        return next();
    } catch (error) {
        return next(error);
    }
};

// Used by `authenticate` once the token is verified.
const applyActingFor = (req, decoded) => {
    const acting = req.actingFor;

    if (!acting || acting.guardianUserId !== String(decoded.userId)) return decoded;

    return {
        ...decoded,
        userId: acting.userId,
        actorUserId: acting.guardianUserId,
        actingForPatientId: acting.patientId,
    };
};

module.exports = {
    actingFor,
    applyActingFor,
};
