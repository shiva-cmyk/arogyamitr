// Home route for each role's area of the app.
const ROLE_HOME = {
    PATIENT: "/patient",
    DOCTOR: "/doctor",
    HOSPITAL: "/hospital",
    ADMIN: "/admin",
    DRIVER: "/driver",
};

export const homePathFor = (role) => ROLE_HOME[role] || "/login";
