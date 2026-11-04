const express = require("express");

const {
    getHospitals,
    getDoctors,
    verifyHospital,
    getMyHospitalDoctors,
    verifyDoctor,
} = require("./verification.controller");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");

// Mounted at /api/admin: platform administrators.
const adminRouter = express.Router();

adminRouter.use(authenticate, authorizeRoles("ADMIN"));

// ?status=PENDING|VERIFIED|REJECTED
adminRouter.get("/hospitals", getHospitals);
adminRouter.put("/hospitals/:id/verification", verifyHospital);

adminRouter.get("/doctors", getDoctors);
adminRouter.put("/doctors/:id/verification", verifyDoctor);

// Mounted at /api/hospitals: a hospital managing doctors who work there.
const hospitalStaffRouter = express.Router();

hospitalStaffRouter.get(
    "/doctors",
    authenticate,
    authorizeRoles("HOSPITAL"),
    getMyHospitalDoctors
);

hospitalStaffRouter.put(
    "/doctors/:id/verification",
    authenticate,
    authorizeRoles("HOSPITAL"),
    verifyDoctor
);

module.exports = {
    adminRouter,
    hospitalStaffRouter,
};
