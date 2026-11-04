const crypto = require("crypto");
const path = require("path");
const mongoose = require("mongoose");

const Report = require("./report.model");
const Patient = require("../patients/patient.model");
const { storage } = require("../../services/storage");
const {
    authorizeDoctorAccess,
} = require("../consents/consent.service");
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
    }).select("+storageKey");

    if (!report) {
        const error = new Error("Report not found");
        error.statusCode = 404;
        throw error;
    }

    if (report.storageKey) {
        await storage.remove(report.storageKey);
    }

    return report;
};

// Stores an uploaded file and creates its report. The file type comes from
// the file's own bytes (see uploadMiddleware), not from the client.
const uploadReport = async (patientUserId, data, file, detectedType) => {
    const patient = await Patient.findOne({ userId: patientUserId });

    if (!patient) {
        const error = new Error("Patient profile not found");
        error.statusCode = 404;
        throw error;
    }

    const storageKey = await storage.save(file.buffer, detectedType.extension);
    const reportId = new mongoose.Types.ObjectId();

    try {
        return await Report.create({
            _id: reportId,
            patientId: patient._id,
            uploadedBy: patientUserId,
            reportType: data.reportType,
            title: data.title.trim(),
            description: data.description?.trim(),
            reportDate: new Date(data.reportDate),
            source: "UPLOAD",
            fileUrl: `/api/reports/${reportId}/file`,
            storageKey,
            checksum: crypto
                .createHash("sha256")
                .update(file.buffer)
                .digest("hex"),
            fileName: path.basename(file.originalname || "report").slice(0, 255),
            fileType: detectedType.type,
            fileSize: file.size,
            notes: data.notes?.trim(),
        });
    } catch (error) {
        // Don't leave an orphaned file behind.
        await storage.remove(storageKey);
        throw error;
    }
};

// The patient who owns the report, or a doctor whose active consent covers
// REPORTS (the read is logged for the patient), may download the file.
const getReportFile = async (user, reportId, meta = {}) => {
    if (!mongoose.Types.ObjectId.isValid(reportId)) {
        const error = new Error("Invalid reportId. Expected MongoDB ObjectId.");
        error.statusCode = 400;
        throw error;
    }

    const report = await Report.findById(reportId).select("+storageKey");
    const notFound = () => {
        const error = new Error("Report not found");
        error.statusCode = 404;
        return error;
    };

    if (!report || !report.storageKey) {
        throw notFound();
    }

    let allowed = false;

    if (user.role === "PATIENT") {
        const patient = await Patient.findOne({ userId: user.userId });
        allowed = Boolean(patient && report.patientId.equals(patient._id));
    } else if (user.role === "DOCTOR") {
        allowed = Boolean(
            await authorizeDoctorAccess(
                user.userId,
                report.patientId,
                "REPORTS",
                { action: "DOWNLOAD_REPORT", ip: meta.ip }
            )
        );
    }

    // Same answer whether the report is missing or not theirs, so ids
    // can't be probed.
    if (!allowed) {
        throw notFound();
    }

    return {
        stream: storage.createReadStream(report.storageKey),
        contentType: report.fileType,
        fileName: report.fileName || "report",
        size: report.fileSize,
    };
};

module.exports = {
    createReport,
    getPatientReports,
    getReportById,
    deleteReport,
    uploadReport,
    getReportFile,
};