const mongoose = require("mongoose");

const MedicalReport = require("./medicalReport.model");
const Patient = require("../patients/patient.model");

// Create medical report
const createMedicalReport = async (patientUserId, data) => {
    const patient = await Patient.findOne({
        userId: patientUserId,
    });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const medicalReport = await MedicalReport.create({
        patientId: patient._id,
        reportType: data.reportType.trim(),
        reportName: data.reportName.trim(),
        fileUrl: data.fileUrl.trim(),
        extractedText: data.extractedText?.trim(),
        analysisStatus: "PENDING",
        prediction: "NOT_AVAILABLE",
    });

    return medicalReport;
};

// Get all reports for logged-in patient
const getPatientMedicalReports = async (patientUserId) => {
    const patient = await Patient.findOne({
        userId: patientUserId,
    });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const reports = await MedicalReport.find({
        patientId: patient._id,
    }).sort({
        createdAt: -1,
    });

    return reports;
};

// Get one report for logged-in patient
const getMedicalReportById = async (
    reportId,
    patientUserId
) => {
    if (!mongoose.Types.ObjectId.isValid(reportId)) {
        const error = new Error(
            "Invalid medical report ID"
        );
        error.statusCode = 400;
        throw error;
    }

    const patient = await Patient.findOne({
        userId: patientUserId,
    });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const report = await MedicalReport.findOne({
        _id: reportId,
        patientId: patient._id,
    });

    if (!report) {
        const error = new Error("Medical report not found");
        error.statusCode = 404;
        throw error;
    }

    return report;
};

module.exports = {
    createMedicalReport,
    getPatientMedicalReports,
    getMedicalReportById,
};