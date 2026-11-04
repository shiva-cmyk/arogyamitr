const express = require("express");

const {
    searchDoctors,
    getPublicDoctor,
    searchHospitals,
    getPublicHospital,
} = require("./discovery.service");
const {
    getDoctorAvailability,
} = require("../appointments/appointment.service");

const { respondWith } = require("../../utils/respondWith");

// Public directory endpoints: only verified doctors and hospitals appear.

// Mounted at /api/doctors after the doctor profile routes.
const doctorDirectoryRouter = express.Router();

doctorDirectoryRouter.get("/", respondWith((req) => searchDoctors(req.query)));
doctorDirectoryRouter.get(
    "/:id",
    respondWith((req) => getPublicDoctor(req.params.id))
);

// ?date=YYYY-MM-DD (in the doctor's time zone)
doctorDirectoryRouter.get(
    "/:id/slots",
    respondWith((req) =>
        getDoctorAvailability(req.params.id, req.query.date)
    )
);

// Mounted at /api/hospitals after the hospital profile routes.
const hospitalDirectoryRouter = express.Router();

hospitalDirectoryRouter.get(
    "/",
    respondWith((req) => searchHospitals(req.query))
);
hospitalDirectoryRouter.get(
    "/:id",
    respondWith((req) => getPublicHospital(req.params.id))
);

module.exports = {
    doctorDirectoryRouter,
    hospitalDirectoryRouter,
};
