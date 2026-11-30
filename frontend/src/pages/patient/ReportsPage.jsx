import { useState } from "react";
import { ExternalLink, FileText, Trash2, Upload } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";

import { api, openProtectedFile } from "../../lib/api";
import { formatDate, formatNumber, isoDate } from "../../lib/format";
import { reportTypeLabel } from "../../lib/labels";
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

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ["application/pdf", "image/png", "image/jpeg"];

const fileSize = (t, bytes) => {
    if (!bytes && bytes !== 0) return "";
    if (bytes < 1024 * 1024) return t("reports.sizeKb", { size: formatNumber(Math.max(1, Math.round(bytes / 1024))) });
    return t("reports.sizeMb", {
        size: formatNumber(bytes / (1024 * 1024), { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    });
};

const checkFile = (t, file) => {
    if (!file) return t("reports.errors.chooseFile");
    if (!ACCEPTED_TYPES.includes(file.type) && !/\.(pdf|png|jpe?g)$/i.test(file.name)) {
        return t("reports.errors.fileType");
    }
    if (file.size > MAX_BYTES) return t("reports.errors.tooBig", { size: fileSize(t, file.size) });
    return null;
};

const UploadDialog = ({ onClose }) => {
    const { t } = useTranslation("patient");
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
        const fileError = checkFile(t, file);
        if (fileError) found.file = fileError;
        if (!form.reportType) found.reportType = t("reports.errors.type");
        if (form.title.trim().length < 2) found.title = t("reports.errors.title");
        if (!form.reportDate) found.reportDate = t("reports.errors.date");
        else if (form.reportDate > isoDate(0)) found.reportDate = t("reports.errors.futureDate");
        setErrors(found);
        if (Object.keys(found).length === 0) upload.mutate();
    };

    const shown = { ...fieldErrors(upload.error), ...errors };

    return (
        <Modal
            title={t("reports.upload.title")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                    <Button type="submit" form="report-upload" loading={upload.isPending}>
                        <Upload size={16} aria-hidden /> {t("common:actions.upload")}
                    </Button>
                </>
            }
        >
            <form id="report-upload" className="stack" onSubmit={submit} noValidate>
                <Field label={t("reports.upload.file")} hint={t("reports.upload.fileHint")} error={shown.file}>
                    {(a11y) => (
                        <input
                            {...a11y}
                            type="file"
                            className="input"
                            accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                            onChange={(e) => {
                                const chosen = e.target.files?.[0] || null;
                                setFile(chosen);
                                setErrors((current) => ({ ...current, file: chosen ? checkFile(t, chosen) : undefined }));
                                if (chosen && !form.title) {
                                    setForm((current) => ({ ...current, title: chosen.name.replace(/\.[^.]+$/, "") }));
                                }
                            }}
                        />
                    )}
                </Field>
                {file && !shown.file && <span className="subtle">{file.name} · {fileSize(t, file.size)}</span>}
                <Select
                    label={t("reports.upload.type")}
                    placeholder={t("reports.upload.select")}
                    options={REPORT_TYPES.map((type) => ({ value: type, label: reportTypeLabel(type) }))}
                    value={form.reportType}
                    onChange={set("reportType")}
                    error={shown.reportType}
                />
                <TextField label={t("reports.upload.titleLabel")} maxLength={200} value={form.title} onChange={set("title")} error={shown.title} />
                <TextField
                    label={t("reports.upload.date")}
                    type="date"
                    max={isoDate(0)}
                    value={form.reportDate}
                    onChange={set("reportDate")}
                    error={shown.reportDate}
                />
                <TextArea
                    label={t("reports.upload.description")}
                    maxLength={1000}
                    value={form.description}
                    onChange={set("description")}
                    error={shown.description}
                />
                <TextArea
                    label={t("reports.upload.notes")}
                    maxLength={1000}
                    value={form.notes}
                    onChange={set("notes")}
                    error={shown.notes}
                />
                {upload.isError && (
                    <Alert tone="danger" title={t("reports.upload.failed")}>{upload.error.message}</Alert>
                )}
            </form>
        </Modal>
    );
};

const DeleteDialog = ({ report, onClose }) => {
    const { t } = useTranslation("patient");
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
            title={t("reports.delete.title")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("reports.delete.keep")}</Button>
                    <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
                        {t("reports.delete.confirm")}
                    </Button>
                </>
            }
        >
            <p>
                <Trans
                    t={t}
                    i18nKey="reports.delete.body"
                    values={{
                        title: report.title,
                        type: reportTypeLabel(report.reportType),
                        date: formatDate(report.reportDate),
                    }}
                    components={{ strong: <strong /> }}
                />
            </p>
            {remove.isError && <Alert tone="danger" title={t("reports.delete.failed")}>{remove.error.message}</Alert>}
        </Modal>
    );
};

const ReportItem = ({ report, onDelete }) => {
    const { t } = useTranslation("patient");
    const [opening, setOpening] = useState(false);
    const [openError, setOpenError] = useState(null);

    const open = async () => {
        setOpening(true);
        setOpenError(null);
        try {
            await openProtectedFile(report.fileUrl);
        } catch (error) {
            setOpenError(error.message || t("common:errors.fileOpen"));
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
                    <Badge tone="brand">{reportTypeLabel(report.reportType)}</Badge>
                    <span className="subtle">{formatDate(report.reportDate)}</span>
                    {report.fileSize ? <span className="subtle">{fileSize(t, report.fileSize)}</span> : null}
                </div>
                {report.description && <span className="muted">{report.description}</span>}
                <ReportAnalysisPanel report={report} />
                {report.hospitalId?.hospitalName && (
                    <span className="subtle">{t("reports.from", { hospital: report.hospitalId.hospitalName })}</span>
                )}
                {openError && <span className="error" role="alert" style={{ color: "var(--danger-600)" }}>{openError}</span>}
            </div>
            <div className="row" style={{ gap: "var(--space-2)" }}>
                {(isUploaded || isWebLink) && (
                    isUploaded ? (
                        <Button variant="secondary" size="sm" loading={opening} onClick={open}>
                            <ExternalLink size={16} aria-hidden /> {t("common:actions.open")}
                        </Button>
                    ) : (
                        <a className="btn btn-secondary btn-sm" href={report.fileUrl} target="_blank" rel="noopener noreferrer">
                            <ExternalLink size={16} aria-hidden /> {t("common:actions.open")}
                        </a>
                    )
                )}
                <Button variant="ghost" size="sm" onClick={() => onDelete(report)} aria-label={t("reports.delete.aria", { title: report.title })}>
                    <Trash2 size={16} aria-hidden />
                </Button>
            </div>
        </li>
    );
};

export const ReportsPage = () => {
    const { t } = useTranslation("patient");
    const reports = useReports();
    const profile = useProfile();
    const [uploading, setUploading] = useState(false);
    const [deleting, setDeleting] = useState(null);

    return (
        <div className="stack">
            <PageHeader
                title={t("reports.title")}
                description={t("reports.description")}
                actions={
                    profile.data && (
                        <Button onClick={() => setUploading(true)}>
                            <Upload size={16} aria-hidden /> {t("reports.uploadReport")}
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
                                title={t("reports.empty.title")}
                                description={t("reports.empty.body")}
                                action={<Button onClick={() => setUploading(true)}>{t("reports.empty.action")}</Button>}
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
