const mongoose = require("mongoose");

const Prescription = require("./prescription.model");
const Patient = require("../patients/patient.model");
const Doctor = require("../doctors/doctor.model");
const Hospital = require("../hospitals/hospital.model");

// Create prescription
const createPrescription = async (doctorUserId, data) => {
    // Find doctor profile using logged-in doctor's User ID
    const doctor = await Doctor.findOne({ userId: doctorUserId });

    if (!doctor) {
        const error = new Error("Doctor profile not found");
        error.statusCode = 404;
        throw error;
    }

    // Validate patientId before MongoDB query
    if (!mongoose.Types.ObjectId.isValid(data.patientId)) {
        const error = new Error(
            "Invalid patientId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    // Validate hospitalId before MongoDB query
    if (!mongoose.Types.ObjectId.isValid(data.hospitalId)) {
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

    // Find hospital
    const hospital = await Hospital.findById(data.hospitalId);

    if (!hospital) {
        const error = new Error("Hospital not found");
        error.statusCode = 404;
        throw error;
    }

    // Create prescription
    const prescription = await Prescription.create({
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

    return prescription;
};

// Get all prescriptions for logged-in patient
const getPatientPrescriptions = async (patientUserId) => {
    const patient = await Patient.findOne({ userId: patientUserId });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const prescriptions = await Prescription.find({
        patientId: patient._id,
    })
        .populate(
            "doctorId",
            "userId specialization qualification experience"
        )
        .populate("hospitalId", "hospitalName hospitalType")
        .sort({ prescriptionDate: -1 });

    return prescriptions;
};

// Get a single prescription for logged-in patient
const getPrescriptionById = async (prescriptionId, patientUserId) => {
    const patient = await Patient.findOne({ userId: patientUserId });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    // Validate prescription ID before MongoDB query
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
            "doctorId",
            "userId specialization qualification experience"
        )
        .populate("hospitalId", "hospitalName hospitalType");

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
    const doctor = await Doctor.findOne({ userId: doctorUserId });

    if (!doctor) {
        const error = new Error("Doctor profile not found");
        error.statusCode = 404;
        throw error;
    }

    // Validate prescription ID
    if (!mongoose.Types.ObjectId.isValid(prescriptionId)) {
        const error = new Error(
            "Invalid prescriptionId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    const allowedStatuses = [
        "ACTIVE",
        "COMPLETED",
        "CANCELLED",
    ];

    if (!allowedStatuses.includes(status)) {
        const error = new Error(
            "Invalid status. Allowed values: ACTIVE, COMPLETED, CANCELLED"
        );
        error.statusCode = 400;
        throw error;
    }

    const prescription = await Prescription.findOneAndUpdate(
        {
            _id: prescriptionId,
            doctorId: doctor._id,
        },
        {
            status,
        },
        {
            new: true,
            runValidators: true,
        }
    );

    if (!prescription) {
        const error = new Error("Prescription not found");
        error.statusCode = 404;
        throw error;
    }

    return prescription;
};

module.exports = {
    createPrescription,
    getPatientPrescriptions,
    getPrescriptionById,
    updatePrescriptionStatus,
};