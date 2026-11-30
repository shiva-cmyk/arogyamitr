const mongoose = require("mongoose");

const Prescription = require("./prescription.model");
const { prescriptionIssued } = require("../notifications/notification.triggers");
const Patient = require("../patients/patient.model");
const Doctor = require("../doctors/doctor.model");
const Hospital = require("../hospitals/hospital.model");
const Appointment = require("../appointments/appointment.model");
const {
    createSchedulesFromPrescription,
    deactivateSchedulesForPrescription,
} = require("../medications/medication.service");
const {
    assertTelemedicinePrescription,
} = require("../consultations/telemedicine.rules");

// Create prescription
const createPrescription = async (doctorUserId, data) => {
    // Find logged-in doctor
    const doctor = await Doctor.findOne({
        userId: doctorUserId,
    });

    if (!doctor) {
        const error = new Error("Doctor profile not found");
        error.statusCode = 404;
        throw error;
    }

    // Only a verified registered practitioner may prescribe
    // (Telemedicine Practice Guidelines 2020).
    if (!doctor.isVerified) {
        const error = new Error(
            "Your profile must be verified before you can write prescriptions"
        );
        error.statusCode = 403;
        throw error;
    }

    // Validate appointment ID
    if (
        !data.appointmentId ||
        !mongoose.Types.ObjectId.isValid(data.appointmentId)
    ) {
        const error = new Error(
            "Invalid appointmentId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    // Find appointment assigned to this doctor
    const appointment = await Appointment.findOne({
        _id: data.appointmentId,
        doctorId: doctor._id,
    });

    if (!appointment) {
        const error = new Error(
            "Appointment not found or not assigned to this doctor"
        );
        error.statusCode = 404;
        throw error;
    }

    // Prescription is allowed only after consultation is completed
    if (appointment.status !== "COMPLETED") {
        const error = new Error(
            "Prescription can only be created after the appointment is completed"
        );
        error.statusCode = 400;
        throw error;
    }

    // Prevent multiple prescriptions for one appointment
    const existingPrescription = await Prescription.findOne({
        appointmentId: appointment._id,
    });

    if (existingPrescription) {
        const error = new Error(
            "A prescription already exists for this appointment"
        );
        error.statusCode = 409;
        throw error;
    }

    // Validate patient ID
    if (
        !data.patientId ||
        !mongoose.Types.ObjectId.isValid(data.patientId)
    ) {
        const error = new Error(
            "Invalid patientId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    // Validate hospital ID
    if (
        !data.hospitalId ||
        !mongoose.Types.ObjectId.isValid(data.hospitalId)
    ) {
        const error = new Error(
            "Invalid hospitalId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    // Find patient
    const patient = await Patient.findById(data.patientId);

    if (!patient) {
        const error = new Error("Patient not found");
        error.statusCode = 404;
        throw error;
    }

    // Patient must match appointment
    if (
        appointment.patientId.toString() !==
        patient._id.toString()
    ) {
        const error = new Error(
            "Appointment does not belong to the selected patient"
        );
        error.statusCode = 403;
        throw error;
    }

    // Find hospital
    const hospital = await Hospital.findById(data.hospitalId);

    if (!hospital) {
        const error = new Error("Hospital not found");
        error.statusCode = 404;
        throw error;
    }

    // Hospital must match appointment
    if (
        appointment.hospitalId.toString() !==
        hospital._id.toString()
    ) {
        const error = new Error(
            "Appointment does not belong to the selected hospital"
        );
        error.statusCode = 400;
        throw error;
    }

    // Doctor must belong to appointment hospital
    if (
        doctor.hospitalId.toString() !==
        hospital._id.toString()
    ) {
        const error = new Error(
            "Doctor does not belong to the selected hospital"
        );
        error.statusCode = 400;
        throw error;
    }

    // Teleconsultations follow the guideline drug lists (O / A / B /
    // prohibited). In-person appointments are unaffected.
    await assertTelemedicinePrescription(appointment, data.medicines);

    // Create prescription
    const prescription = await Prescription.create({
        appointmentId: appointment._id,
        patientId: patient._id,
        doctorId: doctor._id,
        hospitalId: hospital._id,
        diagnosis: data.diagnosis.trim(),
        clinicalNotes: data.clinicalNotes?.trim(),
        medicines: data.medicines,
        generalInstructions: data.generalInstructions?.trim(),
        prescriptionDate: data.prescriptionDate
            ? new Date(data.prescriptionDate)
            : new Date(),
    });

    await prescriptionIssued(prescription);

    // Dose reminders for the patient (never fails the prescription).
    await createSchedulesFromPrescription(prescription);

    return prescription;
};

// Get all prescriptions for logged-in patient
const getPatientPrescriptions = async (patientUserId) => {
    const patient = await Patient.findOne({
        userId: patientUserId,
    });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const prescriptions = await Prescription.find({
        patientId: patient._id,
    })
        .populate(
            "appointmentId",
            "appointmentDate reason status"
        )
        .populate({
            path: "doctorId",
            select: "userId specialization qualification experience",
            populate: { path: "userId", select: "name" },
        })
        .populate(
            "hospitalId",
            "hospitalName hospitalType"
        )
        .sort({
            prescriptionDate: -1,
        });

    return prescriptions;
};

// Get one prescription for logged-in patient
const getPrescriptionById = async (
    prescriptionId,
    patientUserId
) => {
    const patient = await Patient.findOne({
        userId: patientUserId,
    });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    if (!mongoose.Types.ObjectId.isValid(prescriptionId)) {
        const error = new Error(
            "Invalid prescriptionId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    const prescription = await Prescription.findOne({
        _id: prescriptionId,
        patientId: patient._id,
    })
        .populate(
            "appointmentId",
            "appointmentDate reason status"
        )
        .populate({
            path: "doctorId",
            select: "userId specialization qualification experience",
            populate: { path: "userId", select: "name" },
        })
        .populate(
            "hospitalId",
            "hospitalName hospitalType"
        );

    if (!prescription) {
        const error = new Error("Prescription not found");
        error.statusCode = 404;
        throw error;
    }

    return prescription;
};

// Update prescription status by doctor
const updatePrescriptionStatus = async (
    prescriptionId,
    doctorUserId,
    status
) => {
    const doctor = await Doctor.findOne({
        userId: doctorUserId,
    });

    if (!doctor) {
        const error = new Error("Doctor profile not found");
        error.statusCode = 404;
        throw error;
    }

    if (!mongoose.Types.ObjectId.isValid(prescriptionId)) {
        const error = new Error(
            "Invalid prescriptionId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    const prescription = await Prescription.findOne({
        _id: prescriptionId,
        doctorId: doctor._id,
    });

    if (!prescription) {
        const error = new Error("Prescription not found");
        error.statusCode = 404;
        throw error;
    }

    const allowedTransitions = {
        ACTIVE: ["COMPLETED", "CANCELLED"],
        COMPLETED: [],
        CANCELLED: [],
    };

    const allowedStatuses =
        allowedTransitions[prescription.status] || [];

    if (!allowedStatuses.includes(status)) {
        const error = new Error(
            `Cannot change prescription from ${prescription.status} to ${status}`
        );
        error.statusCode = 400;
        throw error;
    }

    prescription.status = status;

    await prescription.save();

    // A cancelled or completed course stops its dose reminders.
    await deactivateSchedulesForPrescription(
        prescription._id,
        `PRESCRIPTION_${status}`
    );

    return prescription;
};

// Prescriptions written by the logged-in doctor.
const getDoctorPrescriptions = async (doctorUserId) => {
    const doctor = await Doctor.findOne({ userId: doctorUserId });

    if (!doctor) {
        const error = new Error("Doctor profile not found");
        error.statusCode = 404;
        throw error;
    }

    return Prescription.find({ doctorId: doctor._id })
        .populate({
            path: "patientId",
            select: "userId",
            populate: { path: "userId", select: "name" },
        })
        .populate("appointmentId", "appointmentDate reason")
        .sort({ prescriptionDate: -1 });
};

module.exports = {
    getDoctorPrescriptions,
    createPrescription,
    getPatientPrescriptions,
    getPrescriptionById,
    updatePrescriptionStatus,
};