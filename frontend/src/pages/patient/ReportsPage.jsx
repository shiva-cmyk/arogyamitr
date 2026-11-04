import { useState } from "react";
import { ExternalLink, FileText, Trash2, Upload } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, openProtectedFile } from "../../lib/api";
import { formatDate, humanize, isoDate } from "../../lib/format";
import {
    Alert,
    Badge,
    Button,
    Card,
    EmptyState,
    Field,
    Modal,
    PageHeader,
    QueryState,
    Select,
    TextArea,
    TextField,
} from "../../components/ui";
import { RequireProfile } from "./PatientComponents";
import { fieldErrors, keys, useProfile, useReports } from "./patientData";
import { ReportAnalysisPanel } from "./ReportAnalysis";

const REPORT_TYPES = [
    "BLOOD_TEST",
    "URINE_TEST",
    "X_RAY",
    "MRI",
    "CT_SCAN",
    "ULTRASOUND",
    "ECG",
    "PRESCRIPTION",
    "DISCHARGE_SUMMARY",
    "OTHER",
];
const TYPE_LABELS = { X_RAY: "X-ray", CT_SCAN: "CT scan", ECG: "ECG", MRI: "MRI" };
const typeLabel = (type) => TYPE_LABELS[type] || humanize(type);

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ["application/pdf", "image/png", "image/jpeg"];

const fileSize = (bytes) => {
    if (!bytes && bytes !== 0) return "";
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const checkFile = (file) => {
    if (!file) return "Choose a PDF, PNG or JPEG file";
    if (!ACCEPTED_TYPES.includes(file.type) && !/\.(pdf|png|jpe?g)$/i.test(file.name)) {
        return "Only PDF, PNG and JPEG files can be uploaded";
    }
    if (file.size > MAX_BYTES) return `This file is ${fileSize(file.size)}. The limit is 10 MB.`;
    return null;
};

const UploadDialog = ({ onClose }) => {
    const queryClient = useQueryClient();
    const [file, setFile] = useState(null);
    const [form, setForm] = useState({
        reportType: "",
        title: "",
        reportDate: isoDate(0),
        description: "",
        notes: "",
    });
    const [errors, setErrors] = useState({});

    const upload = useMutation({
        mutationFn: () => {
            const data = new FormData();
            data.append("file", file);
            data.append("reportType", form.reportType);
            data.append("title", form.title.trim());
            data.append("reportDate", form.reportDate);
            if (form.description.trim()) data.append("description", form.description.trim());
            if (form.notes.trim()) data.append("notes", form.notes.trim());
            return api("/reports/upload", { method: "POST", formData: data });
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: keys.reports });
            onClose();
        },
    });

    const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

    const submit = (event) => {
        event.preventDefault();
        const found = {};
        const fileError = checkFile(file);
        if (fileError) found.file = fileError;
        if (!form.reportType) found.reportType = "Choose the type of report";
        if (form.title.trim().length < 2) found.title = "Give the report a short title";
        if (!form.reportDate) found.reportDate = "Enter the date on the report";
        else if (form.reportDate > isoDate(0)) found.reportDate = "The report date can't be in the future";
        setErrors(found);
        if (Object.keys(found).length === 0) upload.mutate();
    };

    const shown = { ...fieldErrors(upload.error), ...errors };

    return (
        <Modal
            title="Upload a report"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                    <Button type="submit" form="report-upload" loading={upload.isPending}>
                        <Upload size={16} aria-hidden /> Upload
                    </Button>
                </>
            }
        >
            <form id="report-upload" className="stack" onSubmit={submit} noValidate>
                <Field label="File" hint="PDF, PNG or JPEG, up to 10 MB." error={shown.file}>
                    {(a11y) => (
                        <input
                            {...a11y}
                            type="file"
                            className="input"
                            accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                            onChange={(e) => {
                                const chosen = e.target.files?.[0] || null;
                                setFile(chosen);
                                setErrors((current) => ({ ...current, file: chosen ? checkFile(chosen) : undefined }));
                                if (chosen && !form.title) {
                                    setForm((current) => ({ ...current, title: chosen.name.replace(/\.[^.]+$/, "") }));
                                }
                            }}
                        />
                    )}
                </Field>
                {file && !shown.file && <span className="subtle">{file.name} · {fileSize(file.size)}</span>}
                <Select
                    label="Report type"
                    placeholder="Select"
                    options={REPORT_TYPES.map((type) => ({ value: type, label: typeLabel(type) }))}
                    value={form.reportType}
                    onChange={set("reportType")}
                    error={shown.reportType}
                />
                <TextField label="Title" maxLength={200} value={form.title} onChange={set("title")} error={shown.title} />
                <TextField
                    label="Report date"
                    type="date"
                    max={isoDate(0)}
                    value={form.reportDate}
                    onChange={set("reportDate")}
                    error={shown.reportDate}
                />
                <TextArea
                    label="Description (optional)"
                    maxLength={1000}
                    value={form.description}
                    onChange={set("description")}
                    error={shown.description}
                />
                <TextArea
                    label="Private notes (optional)"
                    maxLength={1000}
                    value={form.notes}
                    onChange={set("notes")}
                    error={shown.notes}
                />
                {upload.isError && (
                    <Alert tone="danger" title="Upload failed">{upload.error.message}</Alert>
                )}
            </form>
        </Modal>
    );
};

const DeleteDialog = ({ report, onClose }) => {
    const queryClient = useQueryClient();
    const remove = useMutation({
        mutationFn: () => api(`/reports/${report._id}`, { method: "DELETE" }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: keys.reports });
            onClose();
        },
    });

    return (
        <Modal
            title="Delete this report?"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Keep it</Button>
                    <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
                        Delete permanently
                    </Button>
                </>
            }
        >
            <p>
                <strong>{report.title}</strong> ({typeLabel(report.reportType)},{" "}
                {formatDate(report.reportDate)}) and its file will be removed for good. Doctors
                you've shared records with will no longer see it.
            </p>
            {remove.isError && <Alert tone="danger" title="Couldn't delete">{remove.error.message}</Alert>}
        </Modal>
    );
};

const ReportItem = ({ report, onDelete }) => {
    const [opening, setOpening] = useState(false);
    const [openError, setOpenError] = useState(null);

    const open = async () => {
        setOpening(true);
        setOpenError(null);
        try {
            await openProtectedFile(report.fileUrl);
        } catch (error) {
            setOpenError(error.message || "Could not open the file");
        } finally {
            setOpening(false);
        }
    };

    const isUploaded = report.fileUrl?.startsWith("/api/");
    const isWebLink = /^https?:\/\//i.test(report.fileUrl || "");

    return (
        <li className="list-item" style={{ flexWrap: "wrap" }}>
            <div className="stack-sm" style={{ gap: 2, flex: 1, minWidth: 200 }}>
                <strong>{report.title}</strong>
                <div className="row" style={{ gap: "var(--space-2)" }}>
                    <Badge tone="brand">{typeLabel(report.reportType)}</Badge>
                    <span className="subtle">{formatDate(report.reportDate)}</span>
                    {report.fileSize ? <span className="subtle">{fileSize(report.fileSize)}</span> : null}
                </div>
                {report.description && <span className="muted">{report.description}</span>}
                <ReportAnalysisPanel report={report} />
                {report.hospitalId?.hospitalName && (
                    <span className="subtle">From {report.hospitalId.hospitalName}</span>
                )}
                {openError && <span className="error" role="alert" style={{ color: "var(--danger-600)" }}>{openError}</span>}
            </div>
            <div className="row" style={{ gap: "var(--space-2)" }}>
                {(isUploaded || isWebLink) && (
                    isUploaded ? (
                        <Button variant="secondary" size="sm" loading={opening} onClick={open}>
                            <ExternalLink size={16} aria-hidden /> Open
                        </Button>
                    ) : (
                        <a className="btn btn-secondary btn-sm" href={report.fileUrl} target="_blank" rel="noopener noreferrer">
                            <ExternalLink size={16} aria-hidden /> Open
                        </a>
                    )
                )}
                <Button variant="ghost" size="sm" onClick={() => onDelete(report)} aria-label={`Delete ${report.title}`}>
                    <Trash2 size={16} aria-hidden />
                </Button>
            </div>
        </li>
    );
};

export const ReportsPage = () => {
    const reports = useReports();
    const profile = useProfile();
    const [uploading, setUploading] = useState(false);
    const [deleting, setDeleting] = useState(null);

    return (
        <div className="stack">
            <PageHeader
                title="Medical reports"
                description="Keep your test results and scans in one place. Only you, and doctors you choose, can see them."
                actions={
                    profile.data && (
                        <Button onClick={() => setUploading(true)}>
                            <Upload size={16} aria-hidden /> Upload report
                        </Button>
                    )
                }
            />
            <RequireProfile what="reports">
                <Card>
                    <QueryState
                        query={reports}
                        empty={
                            <EmptyState
                                icon={FileText}
                                title="No reports yet"
                                description="Upload a blood test, scan or discharge summary to keep it handy."
                                action={<Button onClick={() => setUploading(true)}>Upload your first report</Button>}
                            />
                        }
                    >
                        {(items) => (
                            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                                {items.map((report) => (
                                    <ReportItem key={report._id} report={report} onDelete={setDeleting} />
                                ))}
                            </ul>
                        )}
                    </QueryState>
                </Card>
                {uploading && <UploadDialog onClose={() => setUploading(false)} />}
                {deleting && <DeleteDialog report={deleting} onClose={() => setDeleting(null)} />}
            </RequireProfile>
        </div>
    );
};
