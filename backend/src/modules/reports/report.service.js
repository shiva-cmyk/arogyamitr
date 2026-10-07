const Report = require("./report.model");
const Patient = require("../patients/patient.model");
const mongoose = require("mongoose");
const createReport = async (patientUserId, data) => {
    const patient = await Patient.findOne({
        userId: patientUserId,
    });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const report = await Report.create({
        patientId: patient._id,
        uploadedBy: patientUserId,
        reportType: data.reportType,
        title: data.title.trim(),
        description: data.description?.trim(),
        reportDate: new Date(data.reportDate),
        fileUrl: data.fileUrl.trim(),
        fileName: data.fileName?.trim(),
        fileType: data.fileType?.trim(),
        fileSize: data.fileSize,
        doctorId: data.doctorId,
        hospitalId: data.hospitalId,
        notes: data.notes?.trim(),
    });

    return report;
};

const getPatientReports = async (patientUserId) => {
    const patient = await Patient.findOne({
        userId: patientUserId,
    });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const reports = await Report.find({
        patientId: patient._id,
    })
        .populate(
            "doctorId",
            "userId specialization qualification"
        )
        .populate(
            "hospitalId",
            "hospitalName hospitalType"
        )
        .sort({ reportDate: -1 });

    return reports;
};

const getReportById = async (reportId, patientUserId) => {
    const patient = await Patient.findOne({
        userId: patientUserId,
    });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    if (!mongoose.Types.ObjectId.isValid(reportId)) {
        const error = new Error(
            "Invalid reportId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    const report = await Report.findOne({
        _id: reportId,
        patientId: patient._id,
    })
        .populate(
            "doctorId",
            "userId specialization qualification"
        )
        .populate(
            "hospitalId",
            "hospitalName hospitalType"
        );

    if (!report) {
        const error = new Error("Report not found");
        error.statusCode = 404;
        throw error;
    }

    return report;
};

const deleteReport = async (reportId, patientUserId) => {
    const patient = await Patient.findOne({
        userId: patientUserId,
    });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    if (!mongoose.Types.ObjectId.isValid(reportId)) {
        const error = new Error(
            "Invalid reportId. Expected MongoDB ObjectId."
        );
        error.statusCode = 400;
        throw error;
    }

    const report = await Report.findOneAndDelete({
        _id: reportId,
        patientId: patient._id,
    });

    if (!report) {
        const error = new Error("Report not found");
        error.statusCode = 404;
        throw error;
    }

    return report;
};

module.exports = {
    createReport,
    getPatientReports,
    getReportById,
    deleteReport,
};