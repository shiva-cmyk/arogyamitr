// Runs the real API against a throwaway in-memory MongoDB filled with demo
// data, so the whole app can be tried without touching a real database.
// Everything is lost when the process stops.
//
//   npm run demo          -> http://localhost:5000
//
// `seed` and `DEMO_PASSWORD` are also exported, so scripts/seedDemo.js can
// put exactly the same data into a real database (see docs/DEPLOYMENT.md).
//
// Demo accounts (password for all: Demo@12345)
//   patient@demo.arogya   Patient (Asha Reddy)
//   doctor@demo.arogya    Doctor  (Dr. Vikram Rao, Cardiology, offers video)
//   hospital@demo.arogya  Hospital (Banjara Heart & Multispeciality)
//   caregiver@demo.arogya Caregiver (Ravi Reddy, Asha's husband)
//   Asha manages a dependant, Lakshmi Reddy (her mother), who has no login.
//   driver@demo.arogya    Ambulance driver (TS09EA1000, Banjara Heart)
//   admin@demo.arogya     Platform admin
//
// The patient has a confirmed VIDEO follow-up with Dr. Vikram Rao starting
// about 10 minutes after the demo starts, so the call room is already open
// (it opens 15 minutes before). Sign in as both in two browsers to try it.
// mongodb-memory-server is a devDependency and is required inside main(),
// so scripts/seedDemo.js can reuse seed() on a production install.
const bcrypt = require("bcryptjs");

const DEMO_PASSWORD = "Demo@12345";
const ALL_DAYS = [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
    "SUNDAY",
];

// A small text PDF, so demo reports are real uploaded files.
const makePdf = (lines) => {
    const content = "BT /F1 11 Tf 50 790 Td 16 TL " + lines.map((l) => `(${l}) '`).join(" ") + " ET";
    const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ];
    let out = "%PDF-1.4\n";
    const offsets = objects.map((body, i) => {
        const offset = out.length;
        out += `${i + 1} 0 obj\n${body}\nendobj\n`;
        return offset;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
    out += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return Buffer.from(out, "latin1");
};

// Lab reports with completed analyses, 30 days of vitals and one fresh
// out-of-range reading, so trends, charts and the alert worklist have data.
const seedHealthData = async ({ patient, patientAccount }) => {
    const crypto = require("crypto");
    const Report = require("../src/modules/reports/report.model");
    const { Vital } = require("../src/modules/vitals/vital.model");
    const { storage } = require("../src/services/storage");
    const { ingestBatch } = require("../src/modules/vitals/vital.service");

    patient.aiConsent = { text: true, images: false, updatedAt: new Date() };
    await patient.save();

    const labs = [
        { date: "2026-05-10", hb: 12.6, a1c: 6.1, ldl: 128 },
        { date: "2026-10-18", hb: 11.4, a1c: 6.6, ldl: 112 },
    ];

    for (const lab of labs) {
        const buffer = makePdf([
            "City Diagnostics, Hyderabad - Laboratory Report",
            `Date: ${lab.date}`,
            "Test                Result   Unit    Reference",
            `Hemoglobin          ${lab.hb}     g/dL    12.0 - 15.0`,
            `HbA1c               ${lab.a1c}      %       4.0 - 5.6`,
            `LDL Cholesterol     ${lab.ldl}      mg/dL   0 - 100`,
        ]);
        const id = new (require("mongoose").Types.ObjectId)();
        const flag = (v, min, max) => (v < min ? "LOW" : v > max ? "HIGH" : "WITHIN_RANGE");

        await Report.create({
            _id: id,
            patientId: patient._id,
            uploadedBy: patientAccount._id,
            reportType: "BLOOD_TEST",
            title: `Blood test ${lab.date}`,
            reportDate: new Date(lab.date),
            source: "UPLOAD",
            fileUrl: `/api/reports/${id}/file`,
            storageKey: await storage.save(buffer, "pdf"),
            checksum: crypto.createHash("sha256").update(buffer).digest("hex"),
            fileName: `blood-test-${lab.date}.pdf`,
            fileType: "application/pdf",
            fileSize: buffer.length,
            analysis: {
                status: "COMPLETED",
                source: "TEXT",
                analyzedAt: new Date(lab.date),
                labResults: [
                    { name: "Hemoglobin", code: "hemoglobin", displayName: "Hemoglobin", value: lab.hb, unit: "g/dL", referenceMin: 12, referenceMax: 15, referenceText: "12.0 - 15.0", flag: flag(lab.hb, 12, 15), confirmedByPatient: true },
                    { name: "HbA1c", code: "hba1c", displayName: "HbA1c", value: lab.a1c, unit: "%", referenceMin: 4, referenceMax: 5.6, referenceText: "4.0 - 5.6", flag: flag(lab.a1c, 4, 5.6), confirmedByPatient: true },
                    { name: "LDL Cholesterol", code: "ldl", displayName: "LDL cholesterol", value: lab.ldl, unit: "mg/dL", referenceMin: 0, referenceMax: 100, referenceText: "0 - 100", flag: flag(lab.ldl, 0, 100), confirmedByPatient: true },
                ],
                summary: "Values read from your report. Compare them with the document.",
            },
        });
    }

    const watch = { kind: "WEARABLE", app: "HEALTH_CONNECT", device: "Galaxy Watch 6" };
    const cuff = { kind: "CLINICAL_DEVICE", device: "Omron HEM-7120" };
    const readings = [];
    const jitter = (base, spread) => Math.round((base + (Math.random() - 0.5) * spread) * 10) / 10;

    for (let day = 30; day >= 1; day -= 1) {
        const at = (hour) => new Date(Date.now() - day * 86400000 + hour * 3600000);
        readings.push(
            { patientId: patient._id, type: "HEART_RATE", unit: "bpm", value: Math.round(jitter(76, 14)), measuredAt: at(9), source: watch },
            { patientId: patient._id, type: "SPO2", unit: "%", value: Math.round(jitter(97, 3)), measuredAt: at(23), source: watch },
            { patientId: patient._id, type: "STEPS", unit: "steps", value: Math.round(jitter(6500, 4000)), measuredAt: at(20), source: watch },
            { patientId: patient._id, type: "BLOOD_PRESSURE", unit: "mmHg", systolic: Math.round(jitter(132, 12)), diastolic: Math.round(jitter(84, 8)), measuredAt: at(8), source: cuff }
        );
    }

    await Vital.insertMany(readings);

    // A fresh reading through the real pipeline, raising a live alert.
    await ingestBatch(patientAccount._id, [
        { type: "BLOOD_PRESSURE", systolic: 162, diastolic: 98, measuredAt: new Date(Date.now() - 20 * 60000).toISOString(), source: cuff },
    ]);
};

// Medicine schedules with two weeks of dose history, a caregiver (Ravi)
// linked to Asha, and Asha's mother as a dependant she manages.
const seedCareData = async ({ patient, patientAccount, prescription, password }) => {
    const User = require("../src/modules/auth/auth.model");
    const Patient = require("../src/modules/patients/patient.model");
    const { MedicationSchedule, DoseLog } = require("../src/modules/medications/medication.model");
    const { CaregiverLink } = require("../src/modules/caregivers/caregiver.model");
    const { createSchedulesFromPrescription, doseInstants } = require("../src/modules/medications/medication.service");
    const { createDependant } = require("../src/modules/caregivers/caregiver.service");
    const { localDateOf } = require("../src/utils/zonedTime");

    const today = localDateOf(new Date(), "Asia/Kolkata");
    const twoWeeksAgo = localDateOf(new Date(Date.now() - 14 * 86400000), "Asia/Kolkata");

    // Aspirin + Atorvastatin from the prescription, plus Metformin (BD) and
    // a vitamin Asha added herself.
    const prescribed = prescription ? await createSchedulesFromPrescription(prescription) : [];
    const metformin = await MedicationSchedule.create({
        patientId: patient._id,
        name: "Metformin",
        dosage: "500 mg",
        instructions: "With breakfast and dinner",
        timesOfDay: ["09:00", "21:00"],
        startDate: twoWeeksAgo,
        source: { kind: "MANUAL" },
        frequencyText: "BD",
    });
    await MedicationSchedule.create({
        patientId: patient._id,
        name: "Vitamin D3",
        dosage: "1000 IU",
        timesOfDay: ["13:00"],
        startDate: today,
        source: { kind: "MANUAL" },
    });

    // Past doses: mostly taken, a few skipped or missed, so adherence and
    // the doctor's view have something real to show.
    const logs = [];
    let n = 0;
    for (const schedule of [...prescribed, metformin]) {
        const doses = doseInstants(schedule, new Date(Date.now() - 14 * 86400000), new Date(Date.now() - 3 * 3600000));
        for (const dose of doses) {
            n += 1;
            const status = n % 11 === 0 ? "MISSED" : n % 17 === 0 ? "SKIPPED" : "TAKEN";
            logs.push({
                scheduleId: schedule._id,
                patientId: patient._id,
                scheduledFor: dose.at,
                status,
                takenAt: status === "TAKEN" ? new Date(dose.at.getTime() + 10 * 60000) : null,
            });
        }
    }
    await DoseLog.insertMany(logs);

    // Count today's earlier doses too: the reminder sweep then reminds or
    // marks missed the last few hours, so "Today" has something to act on.
    await MedicationSchedule.updateMany(
        { patientId: patient._id },
        { $set: { effectiveFrom: new Date(Date.now() - 14 * 86400000) } }
    );

    // Ravi, Asha's husband, follows her alerts, medicines and SOS.
    const caregiverAccount = await User.create({
        name: "Ravi Reddy",
        email: "caregiver@demo.arogya",
        role: "PATIENT",
        phone: "9876500000",
        password,
    });
    await Patient.create({ userId: caregiverAccount._id, gender: "MALE", bloodGroup: "O+" });
    await CaregiverLink.create({
        patientId: patient._id,
        patientUserId: patientAccount._id,
        inviteeEmail: caregiverAccount.email,
        caregiverUserId: caregiverAccount._id,
        relationship: "Husband",
        scopes: ["VIEW_VITALS", "VIEW_ALERTS", "VIEW_MEDICATIONS", "VIEW_APPOINTMENTS", "RECEIVE_SOS"],
        status: "ACTIVE",
        acceptedAt: new Date(),
    });

    // Asha's mother, who has no phone: Asha acts for her.
    const lakshmi = await createDependant(patientAccount._id, {
        name: "Lakshmi Reddy",
        relationship: "Mother",
        dateOfBirth: "1951-02-20",
        gender: "FEMALE",
        bloodGroup: "O+",
        allergies: ["Sulfa drugs"],
        medicalHistory: [{ condition: "Hypertension" }, { condition: "Osteoarthritis (knees)" }],
    });
    await MedicationSchedule.create({
        patientId: lakshmi._id,
        name: "Amlodipine",
        dosage: "5 mg",
        instructions: "After breakfast",
        timesOfDay: ["09:00"],
        startDate: twoWeeksAgo,
        source: { kind: "MANUAL" },
        effectiveFrom: new Date(Date.now() - 86400000),
    });
    // Ravi also gets Lakshmi's SOS alerts.
    await CaregiverLink.create({
        patientId: lakshmi._id,
        patientUserId: patientAccount._id,
        inviteeEmail: caregiverAccount.email,
        caregiverUserId: caregiverAccount._id,
        relationship: "Son-in-law",
        scopes: ["VIEW_MEDICATIONS", "RECEIVE_SOS"],
        status: "ACTIVE",
        acceptedAt: new Date(),
    });
};

const seed = async () => {
    const User = require("../src/modules/auth/auth.model");
    const Patient = require("../src/modules/patients/patient.model");
    const Doctor = require("../src/modules/doctors/doctor.model");
    const Hospital = require("../src/modules/hospitals/hospital.model");
    const Ambulance = require("../src/modules/ambulances/ambulance.model");
    const Appointment = require("../src/modules/appointments/appointment.model");
    const Prescription = require("../src/modules/prescriptions/prescription.model");
    const { AccessGrant } = require("../src/modules/consents/consent.model");

    const password = await bcrypt.hash(DEMO_PASSWORD, 10);
    const user = (name, email, role, phone) =>
        User.create({ name, email, role, phone, password });
    const verified = { isVerified: true, verificationStatus: "VERIFIED", verifiedAt: new Date() };

    const admin = await user("Platform Admin", "admin@demo.arogya", "ADMIN");

    const hospitalSpecs = [
        { email: "hospital@demo.arogya", name: "Banjara Heart & Multispeciality", coords: [78.4483, 17.4126], specs: ["Cardiology", "Neurology", "Emergency Medicine"], er: 6, icu: 2 },
        { email: "kims@demo.arogya", name: "Secunderabad General Hospital", coords: [78.4983, 17.4399], specs: ["General Medicine", "Orthopaedics"], er: 4, icu: 0 },
        { email: "gachibowli@demo.arogya", name: "Gachibowli Care Hospital", coords: [78.3489, 17.4401], specs: ["Paediatrics", "Endocrinology"], er: 3, icu: 1 },
    ];

    const hospitals = [];

    for (const [index, spec] of hospitalSpecs.entries()) {
        const account = await user(spec.name, spec.email, "HOSPITAL", `04066${String(index).padStart(5, "0")}`);
        hospitals.push(
            await Hospital.create({
                userId: account._id,
                hospitalName: spec.name,
                registrationNumber: `TS-HOSP-${1001 + index}`,
                hospitalType: "MULTISPECIALTY",
                phone: account.phone,
                address: { city: "Hyderabad", state: "Telangana", country: "India" },
                location: { type: "Point", coordinates: spec.coords },
                specializations: spec.specs,
                facilities: ["24x7 ER", "ICU", "Pharmacy"],
                emergencyAvailable: true,
                // Sample ABDM Health Facility Registry id (format only).
                hfrId: index === 0 ? "IN3610000001" : undefined,
                emergencyCapacity: {
                    erBedsAvailable: spec.er,
                    icuBedsAvailable: spec.icu,
                    acceptingEmergencies: true,
                    updatedAt: new Date(),
                },
                ...verified,
            })
        );
    }

    // One hospital waiting for admin approval.
    const pendingAccount = await user("Kukatpally Clinic", "pending-hospital@demo.arogya", "HOSPITAL");
    await Hospital.create({
        userId: pendingAccount._id,
        hospitalName: "Kukatpally Clinic",
        registrationNumber: "TS-HOSP-2001",
        address: { city: "Hyderabad" },
        location: { type: "Point", coordinates: [78.4011, 17.4948] },
        emergencyAvailable: true,
    });

    const timings = ALL_DAYS.map((day) => ({ day, startTime: "09:00", endTime: "13:00" }));
    const doctorSpecs = [
        { email: "doctor@demo.arogya", name: "Dr. Vikram Rao", specialization: "Cardiology", hospital: 0, experience: 18, fee: 800 },
        { email: "meera@demo.arogya", name: "Dr. Meera Iyer", specialization: "Neurology", hospital: 0, experience: 12, fee: 900 },
        { email: "arjun@demo.arogya", name: "Dr. Arjun Shah", specialization: "General Medicine", hospital: 1, experience: 9, fee: 500 },
        { email: "fatima@demo.arogya", name: "Dr. Fatima Khan", specialization: "Endocrinology", hospital: 2, experience: 14, fee: 700 },
        { email: "kiran@demo.arogya", name: "Dr. Kiran Patel", specialization: "Paediatrics", hospital: 2, experience: 7, fee: 600 },
    ];

    const doctors = [];

    for (const [index, spec] of doctorSpecs.entries()) {
        const account = await user(spec.name, spec.email, "DOCTOR");
        doctors.push(
            await Doctor.create({
                userId: account._id,
                hospitalId: hospitals[spec.hospital]._id,
                specialization: spec.specialization,
                qualification: "MBBS, MD",
                experience: spec.experience,
                licenseNumber: `TSMC-${50000 + index}`,
                consultationFee: spec.fee,
                bio: `${spec.specialization} specialist with ${spec.experience} years of experience.`,
                consultationTimings: timings,
                slotDurationMinutes: 20,
                // Sample ABDM Healthcare Professionals Registry id (format only).
                hprId: index === 0 ? "71-0000-0000-0001" : undefined,
                offersVideo: index === 0,
                ...verified,
            })
        );
    }

    // A doctor waiting for their hospital's approval.
    const pendingDoctor = await user("Dr. Rahul Verma", "pending-doctor@demo.arogya", "DOCTOR");
    await Doctor.create({
        userId: pendingDoctor._id,
        hospitalId: hospitals[0]._id,
        specialization: "Cardiology",
        qualification: "MBBS",
        licenseNumber: "TSMC-60001",
        consultationTimings: timings,
    });

    const patientAccount = await user("Asha Reddy", "patient@demo.arogya", "PATIENT", "9876543210");
    const patient = await Patient.create({
        userId: patientAccount._id,
        dateOfBirth: new Date("1979-06-14"),
        gender: "FEMALE",
        bloodGroup: "B+",
        height: 158,
        weight: 66,
        address: { city: "Hyderabad", state: "Telangana" },
        emergencyContact: { name: "Ravi Reddy", relationship: "Husband", phone: "9876500000" },
        allergies: ["Penicillin"],
        medicalHistory: [{ condition: "Type 2 diabetes", diagnosedDate: new Date("2019-03-01") }],
    });

    // A past, completed consultation with a prescription.
    const past = await Appointment.create({
        patientId: patient._id,
        doctorId: doctors[0]._id,
        hospitalId: hospitals[0]._id,
        appointmentDate: new Date(Date.now() - 14 * 86400000),
        reason: "Chest discomfort on exertion",
        status: "COMPLETED",
        doctorNotes: "ECG normal. Advised lipid profile.",
    });

    const prescription = await Prescription.create({
        appointmentId: past._id,
        patientId: patient._id,
        doctorId: doctors[0]._id,
        hospitalId: hospitals[0]._id,
        diagnosis: "Stable angina, to be evaluated",
        medicines: [
            { name: "Aspirin", dosage: "75 mg", frequency: "Once daily", duration: "30 days", instructions: "After breakfast" },
            { name: "Atorvastatin", dosage: "20 mg", frequency: "Once daily", duration: "30 days", instructions: "At night" },
        ],
        generalInstructions: "Walk 30 minutes daily. Review with lipid profile in 2 weeks.",
        prescriptionDate: past.appointmentDate,
    }).catch((error) => console.warn("Demo prescription skipped:", error.message));

    await AccessGrant.create({
        patientId: patient._id,
        doctorId: doctors[0]._id,
        scopes: ["PROFILE", "REPORTS", "PRESCRIPTIONS", "APPOINTMENTS", "VITALS"],
        expiresAt: new Date(Date.now() + 30 * 86400000),
        createdVia: "APPOINTMENT",
        appointmentId: past._id,
    });

    // A confirmed video follow-up whose call window is open right away.
    const videoStart = new Date(Math.ceil((Date.now() + 10 * 60000) / 60000) * 60000);
    await Appointment.create({
        patientId: patient._id,
        doctorId: doctors[0]._id,
        hospitalId: hospitals[0]._id,
        appointmentDate: videoStart,
        reason: "Follow-up: review lipid profile",
        status: "CONFIRMED",
        mode: "VIDEO",
        durationMinutes: 20,
    });

    await seedHealthData({ patient, patientAccount });
    await seedCareData({ patient, patientAccount, prescription, password });

    // The first hospital's first ambulance has a driver login for the
    // driver app (/driver).
    const driverAccount = await user("Ravi Kumar", "driver@demo.arogya", "DRIVER", "9000000010");

    for (const [index, hospital] of hospitals.entries()) {
        await Ambulance.create({
            hospitalId: hospital._id,
            vehicleNumber: `TS09EA${1000 + index * 2}`,
            driverName: ["Ravi Kumar", "Suresh", "Imran"][index],
            driverPhone: `90000000${10 + index}`,
            currentLocation: hospital.location,
            driverUserId: index === 0 ? driverAccount._id : null,
        });
        await Ambulance.create({
            hospitalId: hospital._id,
            vehicleNumber: `TS09EA${1001 + index * 2}`,
            driverName: ["Mahesh", "Prakash", "Joseph"][index],
            driverPhone: `90000000${20 + index}`,
            currentLocation: hospital.location,
        });
    }

    return { admin };
};

const main = async () => {
    const { MongoMemoryServer } = require("mongodb-memory-server");
    const mongo = await MongoMemoryServer.create({ binary: { version: "8.0.12" } });

    process.env.MONGO_URI = mongo.getUri();
    process.env.NODE_ENV = process.env.NODE_ENV || "development";
    // A second web origin (127.0.0.1:5174, talking to the API on
    // 127.0.0.1:5000) keeps its own sign-in cookie, so two roles - e.g. a
    // doctor and a hospital - can be signed in side by side during a demo.
    process.env.CLIENT_URL =
        process.env.CLIENT_URL || "http://localhost:5173,http://127.0.0.1:5174";
    process.env.JWT_SECRET =
        process.env.JWT_SECRET || "demo-only-secret-0123456789abcdef0123456789";
    process.env.UPLOAD_DIR =
        process.env.UPLOAD_DIR || require("path").join(require("os").tmpdir(), "arogya-demo-uploads");
    // The database is thrown away on exit, so a throwaway encryption key is
    // exactly right here (sensitive fields are still encrypted in MongoDB).
    process.env.FIELD_ENCRYPTION_KEY =
        process.env.FIELD_ENCRYPTION_KEY || require("crypto").randomBytes(32).toString("base64");
    // Demo emails (e.g. password reset links) are printed to the console.
    process.env.EMAIL_PROVIDER = process.env.EMAIL_PROVIDER || "console";

    const mongoose = require("mongoose");
    await mongoose.connect(process.env.MONGO_URI);
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
    await seed();
    await mongoose.disconnect();

    console.log("🌱 Demo data seeded. All demo passwords:", DEMO_PASSWORD);

    // dotenv in server.js never overrides the values set above.
    require("../src/server");

    const stop = async () => {
        await mongo.stop();
        process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
};

module.exports = { seed, DEMO_PASSWORD };

// Only when run as `node scripts/demo.js`; requiring this file just reuses
// seed() and never starts a server or an in-memory MongoDB.
if (require.main === module) {
    main().catch((error) => {
        console.error("❌ Demo failed to start:", error);
        process.exit(1);
    });
}
