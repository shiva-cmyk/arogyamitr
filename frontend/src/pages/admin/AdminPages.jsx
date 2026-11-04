import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import {
    Button,
    Card,
    EmptyState,
    Modal,
    PageHeader,
    QueryState,
    StatusBadge,
    Tabs,
    TextArea,
} from "../../components/ui";

const STATUS_TABS = [
    { value: "PENDING", label: "Pending" },
    { value: "VERIFIED", label: "Verified" },
    { value: "REJECTED", label: "Rejected" },
];

// Approve / reject dialog shared by hospitals and doctors.
const DecisionDialog = ({ subject, onClose, onDecide, pending, error }) => {
    const [note, setNote] = useState("");

    return (
        <Modal
            title={`Review ${subject.title}`}
            onClose={onClose}
            footer={
                <>
                    <Button
                        variant="danger"
                        loading={pending}
                        disabled={!note.trim()}
                        onClick={() => onDecide({ approved: false, note })}
                    >
                        Reject
                    </Button>
                    <Button loading={pending} onClick={() => onDecide({ approved: true, note: note || undefined })}>
                        Approve
                    </Button>
                </>
            }
        >
            <dl className="stack-sm">
                {subject.details.map(([label, value]) => (
                    <div key={label} className="row-between">
                        <dt className="muted">{label}</dt>
                        <dd style={{ margin: 0, fontWeight: 600 }}>{value || "—"}</dd>
                    </div>
                ))}
            </dl>
            <TextArea
                label="Note"
                hint="Required when rejecting. Shared with the applicant."
                value={note}
                onChange={(e) => setNote(e.target.value)}
                error={error?.errors?.note}
            />
            {error && !error.errors?.note && <p className="error">{error.message}</p>}
        </Modal>
    );
};

const VerificationQueue = ({ kind }) => {
    const queryClient = useQueryClient();
    const [status, setStatus] = useState("PENDING");
    const [selected, setSelected] = useState(null);
    const path = kind === "hospitals" ? "/admin/hospitals" : "/admin/doctors";

    const list = useQuery({
        queryKey: ["admin", kind, status],
        queryFn: () => api(`${path}?status=${status}`),
    });

    const decide = useMutation({
        mutationFn: ({ id, decision }) =>
            api(`${path}/${id}/verification`, { method: "PUT", body: decision }),
        onSuccess: () => {
            setSelected(null);
            queryClient.invalidateQueries({ queryKey: ["admin", kind] });
        },
    });

    const toSubject = (item) =>
        kind === "hospitals"
            ? {
                id: item._id,
                title: item.hospitalName,
                details: [
                    ["Registration no.", item.registrationNumber],
                    ["Type", item.hospitalType],
                    ["City", item.address?.city],
                    ["Contact", item.userId?.email],
                    ["Emergency service", item.emergencyAvailable ? "Yes" : "No"],
                    ["Applied", formatDate(item.createdAt)],
                ],
            }
            : {
                id: item._id,
                title: item.userId?.name || "Doctor",
                details: [
                    ["Licence no.", item.licenseNumber],
                    ["Specialization", item.specialization],
                    ["Qualification", item.qualification],
                    ["Hospital", item.hospitalId?.hospitalName],
                    ["Contact", item.userId?.email],
                    ["Applied", formatDate(item.createdAt)],
                ],
            };

    return (
        <div className="stack">
            <Tabs tabs={STATUS_TABS} value={status} onChange={setStatus} label="Verification status" />
            <QueryState
                query={list}
                empty={<EmptyState icon={ShieldCheck} title={`No ${status.toLowerCase()} ${kind}`} />}
            >
                {(items) => (
                    <div className="table-wrap">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Name</th>
                                    <th>{kind === "hospitals" ? "Registration" : "Licence"}</th>
                                    <th>{kind === "hospitals" ? "City" : "Hospital"}</th>
                                    <th>Status</th>
                                    <th><span className="visually-hidden">Actions</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {items.map((item) => {
                                    const subject = toSubject(item);
                                    return (
                                        <tr key={item._id}>
                                            <td><strong>{subject.title}</strong></td>
                                            <td className="mono">{subject.details[0][1]}</td>
                                            <td>{kind === "hospitals" ? item.address?.city : item.hospitalId?.hospitalName}</td>
                                            <td><StatusBadge status={item.verificationStatus} /></td>
                                            <td>
                                                <Button size="sm" variant="secondary" onClick={() => setSelected(subject)}>
                                                    Review
                                                </Button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </QueryState>

            {selected && (
                <DecisionDialog
                    subject={selected}
                    onClose={() => {
                        setSelected(null);
                        decide.reset();
                    }}
                    pending={decide.isPending}
                    error={decide.error}
                    onDecide={(decision) => decide.mutate({ id: selected.id, decision })}
                />
            )}
        </div>
    );
};

export const HospitalsPage = () => (
    <>
        <PageHeader
            title="Hospital verification"
            description="Check each hospital's registration before it can receive patients and emergencies."
        />
        <Card><VerificationQueue kind="hospitals" /></Card>
    </>
);

export const DoctorsPage = () => (
    <>
        <PageHeader
            title="Doctor verification"
            description="Hospitals verify their own doctors; admins can step in when needed."
        />
        <Card><VerificationQueue kind="doctors" /></Card>
    </>
);
