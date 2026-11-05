import { useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDate, formatDateTime } from "../../lib/format";
import { Alert, Button, Card, Modal, TextField } from "../../components/ui";

const REQUESTS_KEY = ["privacy", "requests"];

// The word typed to confirm deletion. It stays in English in every language
// (the label says so) so the check is the same for everyone.
const CONFIRM_WORD = "DELETE";

const saveJson = (data, filename) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
};

const DeleteAccountDialog = ({ onClose }) => {
    const { t } = useTranslation("patient");
    const queryClient = useQueryClient();
    const [confirmText, setConfirmText] = useState("");
    const [reason, setReason] = useState("");

    const erase = useMutation({
        mutationFn: () =>
            api("/privacy/erasure-request", {
                method: "POST",
                body: { reason: reason.trim() || undefined },
            }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: REQUESTS_KEY });
            onClose();
        },
    });

    return (
        <Modal
            title={t("dataRights.dialog.title")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("dataRights.dialog.keep")}</Button>
                    <Button
                        variant="danger"
                        disabled={confirmText.trim().toUpperCase() !== CONFIRM_WORD}
                        loading={erase.isPending}
                        onClick={() => erase.mutate()}
                    >
                        {t("dataRights.dialog.confirm")}
                    </Button>
                </>
            }
        >
            <div className="stack">
                <p>{t("dataRights.dialog.intro")}</p>
                <ul>
                    <li>{t("dataRights.dialog.erased")}</li>
                    <li>{t("dataRights.dialog.signedOut")}</li>
                    <li>{t("dataRights.dialog.retained")}</li>
                </ul>
                <Alert tone="info" title={t("dataRights.dialog.waitingTitle")}>
                    {t("dataRights.dialog.waitingBody")}
                </Alert>
                <TextField
                    label={t("dataRights.dialog.reason")}
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                />
                <TextField
                    label={t("dataRights.dialog.typeToConfirm")}
                    autoComplete="off"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                />
                {erase.isError && <Alert tone="danger">{erase.error.message}</Alert>}
            </div>
        </Modal>
    );
};

// DPDP rights: download everything, or delete the account (with cooling-off).
export const DataRightsCard = () => {
    const { t } = useTranslation("patient");
    const queryClient = useQueryClient();
    const [deleting, setDeleting] = useState(false);
    const requests = useQuery({ queryKey: REQUESTS_KEY, queryFn: () => api("/privacy/requests") });

    const exportData = useMutation({
        mutationFn: () => api("/privacy/export"),
        onSuccess: (data) => {
            saveJson(data, `arogya-mitra-data-${new Date().toISOString().slice(0, 10)}.json`);
            queryClient.invalidateQueries({ queryKey: REQUESTS_KEY });
        },
    });

    const cancel = useMutation({
        mutationFn: (id) => api(`/privacy/requests/${id}/cancel`, { method: "PUT" }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: REQUESTS_KEY }),
    });

    const pending = (requests.data || []).find(
        (request) => request.type === "ERASURE" && ["PENDING", "PROCESSING"].includes(request.status)
    );
    const lastExport = (requests.data || []).find((request) => request.type === "EXPORT");

    return (
        <Card title={t("dataRights.title")}>
            <div className="stack">
                <div className="row-between" style={{ alignItems: "flex-start" }}>
                    <div className="stack-sm" style={{ flex: 1, minWidth: 220 }}>
                        <strong>{t("dataRights.download.title")}</strong>
                        <span className="muted">{t("dataRights.download.body")}</span>
                        {lastExport && (
                            <span className="subtle">
                                {t("dataRights.download.last", { date: formatDateTime(lastExport.createdAt) })}
                            </span>
                        )}
                    </div>
                    <Button variant="secondary" loading={exportData.isPending} onClick={() => exportData.mutate()}>
                        <Download size={16} aria-hidden /> {t("dataRights.download.title")}
                    </Button>
                </div>
                {exportData.isError && <Alert tone="danger">{exportData.error.message}</Alert>}

                <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: 0 }} />

                {pending ? (
                    <Alert tone="warning" icon={Trash2} title={t("dataRights.scheduled.title")}>
                        <div className="stack-sm">
                            <span>{t("dataRights.scheduled.body", { date: formatDate(pending.scheduledFor) })}</span>
                            <div>
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    loading={cancel.isPending}
                                    onClick={() => cancel.mutate(pending._id)}
                                >
                                    {t("dataRights.scheduled.cancel")}
                                </Button>
                            </div>
                            {cancel.isError && <span role="alert">{cancel.error.message}</span>}
                        </div>
                    </Alert>
                ) : (
                    <div className="row-between" style={{ alignItems: "flex-start" }}>
                        <div className="stack-sm" style={{ flex: 1, minWidth: 220 }}>
                            <strong>{t("dataRights.delete.title")}</strong>
                            <span className="muted">{t("dataRights.delete.body")}</span>
                        </div>
                        <Button variant="danger" onClick={() => setDeleting(true)}>
                            <Trash2 size={16} aria-hidden /> {t("dataRights.delete.title")}
                        </Button>
                    </div>
                )}
            </div>
            {deleting && <DeleteAccountDialog onClose={() => setDeleting(false)} />}
        </Card>
    );
};
