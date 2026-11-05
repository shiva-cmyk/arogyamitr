import {
    applyStatusPayload,
    etaText,
    findActiveEmergency,
    hasCoordinates,
    statusHeadline,
} from "../src/lib/emergency";
import { routeForNotification } from "../src/lib/notificationRoute";

describe("emergency helpers", () => {
    const hospital = { _id: "h1", hospitalName: "Apollo Jubilee Hills", phone: "040111" };

    it("applies a socket status payload and keeps the populated hospital", () => {
        const emergency = { _id: "e1", status: "REQUESTED", hospitalId: hospital, ambulanceId: null };
        const next = applyStatusPayload(emergency, {
            emergencyId: "e1",
            status: "HOSPITAL_ACCEPTED",
            hospitalId: "h1",
            ambulanceId: null,
            hospitalAcceptedAt: "2026-11-05T06:00:00.000Z",
        });

        expect(next.status).toBe("HOSPITAL_ACCEPTED");
        expect(next.hospitalId).toBe(hospital);
        expect(next.hospitalAcceptedAt).toBe("2026-11-05T06:00:00.000Z");
    });

    it("replaces the hospital when the SOS moves to another one", () => {
        const next = applyStatusPayload({ hospitalId: hospital }, { hospitalId: "h2" });
        expect(next.hospitalId).toBe("h2");
    });

    it("finds the active emergency", () => {
        expect(findActiveEmergency([{ status: "COMPLETED" }, { status: "ARRIVING", _id: "x" }])._id).toBe("x");
        expect(findActiveEmergency([{ status: "CANCELLED" }])).toBeNull();
    });

    it("tells the patient to call 108/112 when no hospital is available", () => {
        const headline = statusHeadline({ status: "REQUESTED", routingStatus: "NO_HOSPITAL_AVAILABLE" });
        expect(headline.tone).toBe("danger");
        expect(headline.detail).toMatch(/108 or 112/);
    });

    it("estimates ETA from distance only while the ambulance is moving", () => {
        const patient = [78.4867, 17.385];
        const ambulance = [78.5067, 17.385]; // ~2.1 km east
        const moving = { status: "AMBULANCE_DISPATCHED", patientLocation: { coordinates: patient } };

        expect(etaText(moving, ambulance)).toMatch(/^2\.1 km away · roughly 5 min/);
        expect(etaText({ ...moving, status: "HOSPITAL_ACCEPTED" }, ambulance)).toBeNull();
        expect(etaText({ ...moving, etaMinutes: 7.4 }, ambulance)).toBe("About 7 min away");
    });

    it("ignores the [0, 0] placeholder location", () => {
        expect(hasCoordinates([0, 0])).toBe(false);
        expect(hasCoordinates([78.4, 17.3])).toBe(true);
    });
});

describe("notification routing", () => {
    it("opens the screen for the notification's subject", () => {
        expect(routeForNotification({ emergencyId: "e" })).toBe("/sos");
        expect(routeForNotification({ alertId: "a", call: ["108", "112"] })).toBe("/vitals");
        expect(routeForNotification({ appointmentId: "a" })).toBe("/appointments");
        expect(routeForNotification({ prescriptionId: "p" })).toBe("/prescriptions");
        expect(routeForNotification({})).toBe("/inbox");
    });
});
