import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Sparkles } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { Alert, Badge, Button, Modal, StatusBadge } from "../../components/ui";
import { keys } from "./patientData";

const FLAG_TEXT = {
    HIGH: "Above range",
    LOW: "Below range",
    WITHIN_RANGE: "In range",
    NOT_EVALUATED: "Not compared",
};

const rangeText = (r) =>
    r.referenceText ||
    (r.referenceMin != null && r.referenceMax != null
        ? `${r.referenceMin}–${r.referenceMax}`
        : r.referenceMax != null
            ? `< ${r.referenceMax}`
            : r.referenceMin != null
                ? `> ${r.referenceMin}`
                : "—");

const ResultsDialog = ({ report, onClose }) => {
    const queryClient = useQueryClient();
    const results = report.analysis.labResults || [];
    const [edits, setEdits] = useState({});
    const confirmed = results.length > 0 && results.every((r) => r.confirmedByPatient);

    const confirm = useMutation({
        mutationFn: () =>
            api(`/reports/${report._id}/lab-results/confirm`, {
                method: "PUT",
                body: {
                    corrections: Object.entries(edits)
                        .filter(([, value]) => value !== "" && Number.isFinite(Number(value)))
                        .map(([index, value]) => ({ index: Number(index), value: Number(value) })),
                },
            }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: keys.reports });
            queryClient.invalidateQueries({ queryKey: ["patient", "trends"] });
            onClose();
        },
    });

    return (
        <Modal
            title={`Results: ${report.title}`}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Close</Button>
                    <Button loading={confirm.isPending} onClick={() => confirm.mutate()}>
                        <CheckCircle2 size={16} aria-hidden />
                        {confirmed ? "Save corrections" : "These match my report"}
                    </Button>
                </>
            }
        >
            <Alert tone="warning" icon={AlertTriangle}>
                These values were read automatically. Compare each one with your
                report and correct any mistakes before relying on them.
            </Alert>

            {(report.analysis.warnings || []).map((warning) => (
                <p key={warning} className="subtle">{warning}</p>
            ))}

            {report.analysis.summary && <p><strong>{report.analysis.summary}</strong></p>}

            <div className="table-wrap">
                <table className="table">
                    <thead>
                        <tr>
                            <th>Test</th>
                            <th>Value</th>
                            <th>Lab range</th>
                            <th>Result</th>
                        </tr>
                    </thead>
                    <tbody>
                        {results.map((r, index) => (
                            <tr key={`${r.name}-${index}`}>
                                <td>
                                    {r.displayName || r.name}
                                    {!r.verifiedInSource && (
                                        <div className="subtle">Couldn't be matched to your document</div>
                                    )}
                                </td>
                                <td>
                                    <label className="visually-hidden" htmlFor={`v-${index}`}>
                                        {r.displayName || r.name} value
                                    </label>
                                    <input
                                        id={`v-${index}`}
                                        className="input"
                                        style={{ maxWidth: 110, minHeight: 32, padding: "4px 8px" }}
                                        inputMode="decimal"
                                        value={edits[index] ?? (r.value ?? r.valueText ?? "")}
                                        onChange={(e) => setEdits({ ...edits, [index]: e.target.value })}
                                    />{" "}
                                    <span className="subtle">{r.unit}</span>
                                </td>
                                <td className="subtle">{rangeText(r)}</td>
                                <td>
                                    <Badge tone={r.flag === "WITHIN_RANGE" ? "success" : r.flag === "NOT_EVALUATED" ? undefined : "danger"}>
                                        {FLAG_TEXT[r.flag] || r.flag}
                                    </Badge>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {report.analysis.explanation && (
                <div className="stack-sm">
                    <strong>In plain language</strong>
                    <p className="muted" style={{ whiteSpace: "pre-line" }}>{report.analysis.explanation}</p>
                </div>
            )}

            {confirm.isError && <p className="error">{confirm.error.message}</p>}

            <p className="disclaimer">
                This is information to help you understand your report, not a diagnosis.
                Discuss your results with your doctor.
            </p>
        </Modal>
    );
};

// Status and actions for AI reading of one uploaded report.
export const ReportAnalysisPanel = ({ report }) => {
    const queryClient = useQueryClient();
    const [open, setOpen] = useState(false);
    const status = report.analysis?.status || "NOT_REQUESTED";
    const running = status === "PENDING" || status === "PROCESSING";

    // Keep the list fresh until the background job finishes.
    useEffect(() => {
        if (!running) return undefined;
        const timer = setInterval(
            () => queryClient.invalidateQueries({ queryKey: keys.reports }),
            4000
        );
        return () => clearInterval(timer);
    }, [running, queryClient]);

    const start = useMutation({
        mutationFn: () => api(`/reports/${report._id}/analyze`, { method: "POST" }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.reports }),
    });

    if (report.source !== "UPLOAD") return null;

    const outOfRange = (report.analysis?.labResults || []).filter(
        (r) => r.flag === "HIGH" || r.flag === "LOW"
    ).length;

    return (
        <div className="row" style={{ gap: "var(--space-2)", marginTop: 4 }}>
            {status === "COMPLETED" ? (
                <>
                    <Badge tone={outOfRange ? "warning" : "success"}>
                        {outOfRange ? `${outOfRange} outside range` : "All read values in range"}
                    </Badge>
                    <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
                        View results
                    </Button>
                    {report.analysis.analyzedAt && (
                        <span className="subtle">Read {formatDateTime(report.analysis.analyzedAt)}</span>
                    )}
                </>
            ) : running ? (
                <StatusBadge status="PROCESSING" />
            ) : (
                <Button size="sm" variant="secondary" loading={start.isPending} onClick={() => start.mutate()}>
                    <Sparkles size={16} aria-hidden />
                    {status === "FAILED" ? "Try reading again" : "Read values with AI"}
                </Button>
            )}

            {status === "FAILED" && report.analysis?.errorMessage && (
                <span className="subtle">{report.analysis.errorMessage}</span>
            )}

            {start.isError && (
                <span className="subtle" role="alert">
                    {start.error.message}
                    {start.error.status === 403 && (
                        <>
                            {" "}
                            <Link to="/patient/privacy">Open privacy settings</Link>
                        </>
                    )}
                </span>
            )}

            {open && <ResultsDialog report={report} onClose={() => setOpen(false)} />}
        </div>
    );
};
