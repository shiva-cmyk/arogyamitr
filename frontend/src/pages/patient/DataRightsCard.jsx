import { useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { formatDate, formatDateTime } from "../../lib/format";
import { Alert, Button, Card, Modal, TextField } from "../../components/ui";

const REQUESTS_KEY = ["privacy", "requests"];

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
            title="Delete your account?"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Keep my account</Button>
                    <Button
                        variant="danger"
                        disabled={confirmText.trim().toUpperCase() !== "DELETE"}
                        loading={erase.isPending}
                        onClick={() => erase.mutate()}
                    >
                        Delete my account
                    </Button>
                </>
            }
        >
            <div className="stack">
                <p>This can&apos;t be undone once it happens. When your account is deleted:</p>
                <ul>
                    <li>Your profile, uploaded reports and files, vitals, notifications and sharing permissions are permanently erased.</li>
                    <li>You&apos;re signed out everywhere and can no longer sign in.</li>
                    <li>
                        Consultation and prescription records your doctors and hospitals must keep by law stay with
                        them, without your name or contact details.
                    </li>
                </ul>
                <Alert tone="info" title="7-day waiting period">
                    Nothing is deleted for 7 days, and you can cancel any time before then. Download your data
                    first if you want a copy.
                </Alert>
                <TextField
                    label="Why are you leaving? (optional)"
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                />
                <TextField
                    label='Type "DELETE" to confirm'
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
        <Card title="Your data">
            <div className="stack">
                <div className="row-between" style={{ alignItems: "flex-start" }}>
                    <div className="stack-sm" style={{ flex: 1, minWidth: 220 }}>
                        <strong>Download my data</strong>
                        <span className="muted">
                            A copy of everything we hold about you: profile, appointments, prescriptions, reports and
                            their readings, vitals, sharing and access history, as a JSON file.
                        </span>
                        {lastExport && (
                            <span className="subtle">Last downloaded {formatDateTime(lastExport.createdAt)}</span>
                        )}
                    </div>
                    <Button variant="secondary" loading={exportData.isPending} onClick={() => exportData.mutate()}>
                        <Download size={16} aria-hidden /> Download my data
                    </Button>
                </div>
                {exportData.isError && <Alert tone="danger">{exportData.error.message}</Alert>}

                <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: 0 }} />

                {pending ? (
                    <Alert tone="warning" icon={Trash2} title="Your account is scheduled for deletion">
                        <div className="stack-sm">
                            <span>
                                It will be deleted after {formatDate(pending.scheduledFor)}. Until then everything
                                works as normal, and you can change your mind.
                            </span>
                            <div>
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    loading={cancel.isPending}
                                    onClick={() => cancel.mutate(pending._id)}
                                >
                                    Cancel deletion
                                </Button>
                            </div>
                            {cancel.isError && <span role="alert">{cancel.error.message}</span>}
                        </div>
                    </Alert>
                ) : (
                    <div className="row-between" style={{ alignItems: "flex-start" }}>
                        <div className="stack-sm" style={{ flex: 1, minWidth: 220 }}>
                            <strong>Delete my account</strong>
                            <span className="muted">
                                Permanently erase your account and health data after a 7-day waiting period.
                            </span>
                        </div>
                        <Button variant="danger" onClick={() => setDeleting(true)}>
                            <Trash2 size={16} aria-hidden /> Delete my account
                        </Button>
                    </div>
                )}
            </div>
            {deleting && <DeleteAccountDialog onClose={() => setDeleting(false)} />}
        </Card>
    );
};
