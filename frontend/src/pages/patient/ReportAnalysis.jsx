import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Sparkles } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { resultFlagLabel } from "../../lib/labels";
import { Alert, Badge, Button, Modal, StatusBadge } from "../../components/ui";
import { keys } from "./patientData";

// Flags with their own wording under `patient:analysis.flag`.
const FLAGS = ["HIGH", "LOW", "WITHIN_RANGE", "NOT_EVALUATED"];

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
    const { t } = useTranslation("patient");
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
            title={t("analysis.results.title", { title: report.title })}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("common:actions.close")}</Button>
                    <Button loading={confirm.isPending} onClick={() => confirm.mutate()}>
                        <CheckCircle2 size={16} aria-hidden />
                        {confirmed ? t("analysis.results.saveCorrections") : t("analysis.results.confirmMatch")}
                    </Button>
                </>
            }
        >
            <Alert tone="warning" icon={AlertTriangle}>
                {t("analysis.results.warning")}
            </Alert>

            {(report.analysis.warnings || []).map((warning) => (
                <p key={warning} className="subtle">{warning}</p>
            ))}

            {report.analysis.summary && <p><strong>{report.analysis.summary}</strong></p>}

            <div className="table-wrap">
                <table className="table">
                    <thead>
                        <tr>
                            <th>{t("analysis.results.test")}</th>
                            <th>{t("analysis.results.value")}</th>
                            <th>{t("analysis.results.labRange")}</th>
                            <th>{t("analysis.results.result")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {results.map((r, index) => (
                            <tr key={`${r.name}-${index}`}>
                                <td>
                                    {r.displayName || r.name}
                                    {!r.verifiedInSource && (
                                        <div className="subtle">{t("analysis.results.notMatched")}</div>
                                    )}
                                </td>
                                <td>
                                    <label className="visually-hidden" htmlFor={`v-${index}`}>
                                        {t("analysis.results.valueLabel", { name: r.displayName || r.name })}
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
                                        {FLAGS.includes(r.flag) ? t(`analysis.flag.${r.flag}`) : resultFlagLabel(r.flag)}
                                    </Badge>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {report.analysis.explanation && (
                <div className="stack-sm">
                    <strong>{t("analysis.results.plainLanguage")}</strong>
                    <p className="muted" style={{ whiteSpace: "pre-line" }}>{report.analysis.explanation}</p>
                </div>
            )}

            {confirm.isError && <p className="error">{confirm.error.message}</p>}

            <p className="disclaimer">{t("analysis.results.disclaimer")}</p>
        </Modal>
    );
};

// Status and actions for AI reading of one uploaded report.
export const ReportAnalysisPanel = ({ report }) => {
    const { t } = useTranslation("patient");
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
                        {outOfRange ? t("analysis.outOfRange", { count: outOfRange }) : t("analysis.allInRange")}
                    </Badge>
                    <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
                        {t("analysis.viewResults")}
                    </Button>
                    {report.analysis.analyzedAt && (
                        <span className="subtle">{t("analysis.readAt", { date: formatDateTime(report.analysis.analyzedAt) })}</span>
                    )}
                </>
            ) : running ? (
                <StatusBadge status="PROCESSING" />
            ) : (
                <Button size="sm" variant="secondary" loading={start.isPending} onClick={() => start.mutate()}>
                    <Sparkles size={16} aria-hidden />
                    {status === "FAILED" ? t("analysis.tryAgain") : t("analysis.readWithAi")}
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
                            <Link to="/patient/privacy">{t("analysis.openPrivacy")}</Link>
                        </>
                    )}
                </span>
            )}

            {open && <ResultsDialog report={report} onClose={() => setOpen(false)} />}
        </div>
    );
};
