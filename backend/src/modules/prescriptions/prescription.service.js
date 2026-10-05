const Prescription = require("./prescription.model");
const Patient = require("../patients/patient.model");
const Doctor = require("../doctors/doctor.model");
const Hospital = require("../hospitals/hospital.model");

const createPrescription = async (doctorUserId, data) => {
    const doctor = await Doctor.findOne({
        userId: doctorUserId,
    });

    if (!doctor) {
        const error = new Error("Doctor profile not found");
        error.statusCode = 404;
        throw error;
    }

    const patient = await Patient.findById(data.patientId);

    if (!patient) {
        const error = new Error("Patient not found");
        error.statusCode = 404;
        throw error;
    }

    const hospital = await Hospital.findById(data.hospitalId);

    if (!hospital) {
        const error = new Error("Hospital not found");
        error.statusCode = 404;
        throw error;
    }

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
            "doctorId",
            "userId specialization qualification experience"
        )
        .populate(
            "hospitalId",
            "hospitalName hospitalType"
        )
        .sort({ prescriptionDate: -1 });

    return prescriptions;
};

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

    const prescription = await Prescription.findOne({
        _id: prescriptionId,
        patientId: patient._id,
    })
        .populate(
            "doctorId",
            "userId specialization qualification experience"
        )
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

    const allowedStatuses = [
        "ACTIVE",
        "COMPLETED",
        "CANCELLED",
    ];

    if (!allowedStatuses.includes(status)) {
        const error = new Error("Invalid prescription status");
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