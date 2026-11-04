import { useState } from "react";
import { Link } from "react-router-dom";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import "./hospital.css";
import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import {
    Alert,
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
import { useHospitalProfile, useStableCallback } from "./hospitalApi";

const STATUS_TABS = [
    { value: "PENDING", label: "Pending" },
    { value: "VERIFIED", label: "Verified" },
    { value: "REJECTED", label: "Rejected" },
];

const DOCTORS_KEY = ["hospital", "doctors"];

const ReviewDialog = ({ doctor, onClose }) => {
    const queryClient = useQueryClient();
    const [note, setNote] = useState("");
    const [rejecting, setRejecting] = useState(false);

    const decide = useMutation({
        mutationFn: (decision) =>
            api(`/hospitals/doctors/${doctor._id}/verification`, { method: "PUT", body: decision }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: DOCTORS_KEY });
            onClose();
        },
    });

    const close = useStableCallback(() => !decide.isPending && onClose());
    const noteError = decide.error?.errors?.note || (rejecting && !note.trim() ? "Give a reason so the doctor can fix it." : undefined);
    const details = [
        ["Email", doctor.userId?.email],
        ["Phone", doctor.userId?.phone],
        ["Licence no.", doctor.licenseNumber],
        ["Specialization", doctor.specialization],
        ["Qualification", doctor.qualification],
        ["Experience", doctor.experience !== undefined ? `${doctor.experience} yrs` : null],
        ["Status", <StatusBadge key="s" status={doctor.verificationStatus} />],
        ["Applied", formatDate(doctor.createdAt)],
    ];

    return (
        <Modal
            title={`Review Dr. ${doctor.userId?.name || ""}`.trim()}
            onClose={close}
            footer={
                <>
                    <Button
                        variant="danger"
                        loading={decide.isPending && decide.variables?.approved === false}
                        disabled={decide.isPending}
                        onClick={() => {
                            setRejecting(true);
                            if (note.trim()) decide.mutate({ approved: false, note: note.trim() });
                        }}
                    >
                        Reject
                    </Button>
                    <Button
                        loading={decide.isPending && decide.variables?.approved === true}
                        disabled={decide.isPending || doctor.verificationStatus === "VERIFIED"}
                        onClick={() => decide.mutate({ approved: true, note: note.trim() || undefined })}
                    >
                        Approve
                    </Button>
                </>
            }
        >
            <dl className="stack-sm" style={{ margin: 0 }}>
                {details.map(([label, value]) => (
                    <div key={label} className="row-between">
                        <dt className="muted">{label}</dt>
                        <dd style={{ margin: 0, fontWeight: 600 }}>{value || "—"}</dd>
                    </div>
                ))}
            </dl>
            {doctor.verificationNote && <p className="subtle">Previous note: {doctor.verificationNote}</p>}
            <p className="muted">
                Check the licence number with the medical council register before approving. Approved doctors can
                take appointments at your hospital.
            </p>
            <TextArea
                label="Note"
                hint="Required when rejecting. Shared with the doctor."
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                error={noteError}
            />
            {decide.error && !decide.error.errors?.note && (
                <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                    {decide.error.status === 403
                        ? "Your hospital must be verified by Arogya Mitra before it can verify doctors."
                        : decide.error.message}
                </p>
            )}
        </Modal>
    );
};

export const DoctorsPage = () => {
    const [status, setStatus] = useState("PENDING");
    const [selected, setSelected] = useState(null);
    const closeReview = useStableCallback(() => setSelected(null));
    const profile = useHospitalProfile();

    const doctors = useQuery({
        queryKey: [...DOCTORS_KEY, status],
        queryFn: () => api(`/hospitals/doctors?status=${status}`),
    });

    const unverified = profile.data && !profile.data.isVerified;

    return (
        <div className="stack hospital-page">
            <PageHeader
                title="Doctors"
                description="Verify doctors who list your hospital before they can see patients."
            />

            {unverified && (
                <Alert tone="warning" icon={ShieldAlert} title="You can review, but not decide yet">
                    Your hospital is not verified yet, so the system won&apos;t accept your approvals or rejections.
                    An Arogya Mitra admin can still verify these doctors.
                </Alert>
            )}

            <Card>
                <div className="stack">
                    <Tabs tabs={STATUS_TABS} value={status} onChange={setStatus} label="Verification status" />
                    {doctors.error?.status === 404 ? (
                        <EmptyState
                            icon={ShieldCheck}
                            title="Create your hospital profile first"
                            action={<Link to="/hospital/profile">Go to profile</Link>}
                        />
                    ) : (
                        <QueryState
                            query={doctors}
                            empty={<EmptyState icon={ShieldCheck} title={`No ${status.toLowerCase()} doctors`} />}
                        >
                            {(items) => (
                                <div className="table-wrap">
                                    <table className="table">
                                        <thead>
                                            <tr>
                                                <th>Name</th>
                                                <th>Licence</th>
                                                <th>Specialization</th>
                                                <th>Status</th>
                                                <th><span className="visually-hidden">Actions</span></th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {items.map((doctor) => (
                                                <tr key={doctor._id}>
                                                    <td>
                                                        <strong>{doctor.userId?.name || "—"}</strong>
                                                        <div className="subtle">{doctor.userId?.email}</div>
                                                    </td>
                                                    <td className="mono">{doctor.licenseNumber}</td>
                                                    <td>{doctor.specialization}</td>
                                                    <td><StatusBadge status={doctor.verificationStatus} /></td>
                                                    <td>
                                                        <Button size="sm" variant="secondary" onClick={() => setSelected(doctor)}>
                                                            Review
                                                        </Button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </QueryState>
                    )}
                </div>
            </Card>

            {selected && <ReviewDialog doctor={selected} onClose={closeReview} />}
        </div>
    );
};
