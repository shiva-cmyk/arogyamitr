const bcrypt = require("bcryptjs");
const request = require("supertest");

const app = require("../../src/app");
const User = require("../../src/modules/auth/auth.model");
const Doctor = require("../../src/modules/doctors/doctor.model");
const Hospital = require("../../src/modules/hospitals/hospital.model");

const PASSWORD = "Str0ngPassw0rd";

// Hyderabad city centre, as [longitude, latitude].
const CITY_CENTRE = [78.4867, 17.385];

let counter = 0;

const unique = (prefix) => {
    counter += 1;
    return `${prefix}${Date.now()}${counter}`;
};

const auth = (token) => ({ Authorization: `Bearer ${token}` });

const registerAndLogin = async (role, overrides = {}) => {
    const email = `${unique(role.toLowerCase())}@example.com`;

    const registration = await request(app)
        .post("/api/auth/register")
        .send({
            name: `${role} User`,
            email,
            password: PASSWORD,
            role,
            ...overrides,
        });

    if (registration.status !== 201) {
        throw new Error(
            `Registration failed: ${JSON.stringify(registration.body)}`
        );
    }

    const login = await request(app)
        .post("/api/auth/login")
        .send({ email, password: PASSWORD });

    return {
        token: login.body.data.token,
        userId: login.body.data.user.id,
        email,
    };
};

const createPatient = async (profile = {}) => {
    const user = await registerAndLogin("PATIENT");

    const response = await request(app)
        .post("/api/patients/profile")
        .set(auth(user.token))
        .send({ bloodGroup: "O+", allergies: ["Penicillin"], ...profile });

    if (response.status !== 201) {
        throw new Error(
            `Patient profile failed: ${JSON.stringify(response.body)}`
        );
    }

    return { ...user, profile: response.body.data };
};

// Marks a hospital or doctor verified directly in the database, the way an
// admin approval would.
const markVerified = async (Model, id) => {
    const doc = await Model.findByIdAndUpdate(
        id,
        {
            $set: {
                isVerified: true,
                verificationStatus: "VERIFIED",
                verifiedAt: new Date(),
            },
        },
        { returnDocument: "after" }
    );

    return JSON.parse(JSON.stringify(doc));
};

const createAdmin = async () => {
    const email = `${unique("admin")}@example.com`;

    await User.create({
        name: "Platform Admin",
        email,
        password: await bcrypt.hash(PASSWORD, 4),
        role: "ADMIN",
    });

    const login = await request(app)
        .post("/api/auth/login")
        .send({ email, password: PASSWORD });

    return { token: login.body.data.token, userId: login.body.data.user.id };
};

const createHospital = async ({
    coordinates = CITY_CENTRE,
    emergencyAvailable = true,
    verified = true,
    ...profile
} = {}) => {
    const user = await registerAndLogin("HOSPITAL");

    const response = await request(app)
        .post("/api/hospitals/profile")
        .set(auth(user.token))
        .send({
            hospitalName: unique("Hospital "),
            registrationNumber: unique("REG"),
            emergencyAvailable,
            location: { type: "Point", coordinates },
            ...profile,
        });

    if (response.status !== 201) {
        throw new Error(
            `Hospital profile failed: ${JSON.stringify(response.body)}`
        );
    }

    const created = response.body.data;

    return {
        ...user,
        profile: verified
            ? await markVerified(Hospital, created._id)
            : created,
    };
};

const createDoctor = async (
    hospital,
    { verified = true, ...profile } = {}
) => {
    const user = await registerAndLogin("DOCTOR");

    const response = await request(app)
        .post("/api/doctors/profile")
        .set(auth(user.token))
        .send({
            hospitalId: hospital.profile._id,
            specialization: "General Medicine",
            qualification: "MBBS",
            licenseNumber: unique("LIC"),
            ...profile,
        });

    if (response.status !== 201) {
        throw new Error(
            `Doctor profile failed: ${JSON.stringify(response.body)}`
        );
    }

    const created = response.body.data;

    return {
        ...user,
        profile: verified ? await markVerified(Doctor, created._id) : created,
    };
};

const createAmbulance = async (hospital) => {
    const response = await request(app)
        .post("/api/ambulances")
        .set(auth(hospital.token))
        .send({
            vehicleNumber: unique("TS09AB"),
            driverName: "Ravi",
            driverPhone: "9000000000",
        });

    if (response.status !== 201) {
        throw new Error(
            `Ambulance failed: ${JSON.stringify(response.body)}`
        );
    }

    return response.body.data;
};

// The hospital creates a DRIVER login for its ambulance; returns the
// driver's token and the API response.
const createDriverLogin = async (hospital, ambulance) => {
    const email = `${unique("driver")}@example.com`;

    const response = await request(app)
        .post(`/api/ambulances/${ambulance._id}/driver`)
        .set(auth(hospital.token))
        .send({
            name: "Ravi Driver",
            email,
            phone: "9000011111",
            password: PASSWORD,
        });

    if (response.status !== 201) {
        throw new Error(
            `Driver login failed: ${JSON.stringify(response.body)}`
        );
    }

    const login = await request(app)
        .post("/api/auth/login")
        .send({ email, password: PASSWORD });

    return {
        token: login.body.data.token,
        userId: login.body.data.user.id,
        email,
        ambulanceId: ambulance._id,
    };
};

// Offsets a [lng, lat] point by roughly `km` kilometres to the east.
const kmEastOf = ([longitude, latitude], km) => [
    longitude + km / (111.32 * Math.cos((latitude * Math.PI) / 180)),
    latitude,
];

module.exports = {
    PASSWORD,
    CITY_CENTRE,
    auth,
    unique,
    registerAndLogin,
    markVerified,
    createAdmin,
    createPatient,
    createHospital,
    createDoctor,
    createAmbulance,
    createDriverLogin,
    kmEastOf,
};
