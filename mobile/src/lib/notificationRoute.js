// Which screen a tapped notification opens, from the ids in its data
// (see backend notification.triggers.js and vital.service.js).
export const routeForNotification = (data = {}) => {
    if (data.emergencyId) return "/sos";
    if (data.alertId) return "/vitals";
    if (data.appointmentId) return "/appointments";
    if (data.prescriptionId) return "/prescriptions";
    return "/inbox";
};
