import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink, Eye, FileText, Lock, ShieldAlert, ShieldCheck } from "lucide-react";

import { api, openProtectedFile } from "../../lib/api";
import { formatDate, formatDateTime, humanize } from "../../lib/format";
import {
    Alert,
    Badge,
    Button,
    Card,
    EmptyState,
    ErrorState,
    PageHeader,
    Spinner,
    StatusBadge,
    Tabs,
} from "../../components/ui";
import { ProfileGate } from "./shared";
import { ExpiryBadge } from "./PatientsPage";
import { SCOPE_LABELS, keys, patientFacts } from "./doctorData";
import { LabTrends, PatientVitals } from "./PatientMonitoring";
import { FhirExportButton } from "./FhirExportButton";
import { PatientAdherence } from "./PatientAdherence";

const NotShared = ({ what }) => (
    <EmptyState
        icon={Lock}
        title={`${what} not shared`}
        description="The patient hasn't given you access to this part of their record."
    />
);

const Allergies = ({ allergies }) =>
    allergies?.length ? (
        <div className="dr-allergies stack-sm" role="note" aria-label="Allergies">
            <strong style={{ color: "var(--danger-700)" }}>
                <ShieldAlert size={18} aria-hidden style={{ verticalAlign: "-3px" }} /> Allergies
            </strong>
            <div className="row" style={{ gap: "var(--space-2)" }}>
                {allergies.map((allergy) => (
                    <span key={allergy} className="badge">
                        {allergy}
                    </span>
                ))}
            </div>
        </div>
    ) : (
        <Alert tone="info" title="No known allergies recorded">
            The patient hasn't listed any allergies. Confirm verbally before prescribing.
        </Alert>
    );

const bmi = (height, weight) => {
    if (!height || !weight) return null;
    const metres = height / 100;
    return (weight / (metres * metres)).toFixed(1);
};

const Overview = ({ patient }) => {
    const contact = patient.emergencyContact;
    const facts = [
        ["Date of birth", patient.dateOfBirth && formatDate(patient.dateOfBirth)],
        ["Gender", patient.gender && humanize(patient.gender)],
        ["Blood group", patient.bloodGroup],
        ["Height", patient.height && `${patient.height} cm`],
        ["Weight", patient.weight && `${patient.weight} kg`],
        ["BMI", bmi(patient.height, patient.weight)],
        [
            "Emergency contact",
            contact?.name &&
                [contact.name, contact.relationship && `(${contact.relationship})`, contact.phone]
                    .filter(Boolean)
                    .join(" "),
        ],
    ];

    return (
        <div className="grid-2" style={{ alignItems: "start" }}>
            <section className="stack-sm" aria-labelledby="profile-heading">
                <h3 id="profile-heading">Profile</h3>
                <dl className="dr-dl">
                    {facts.map(([label, value]) => (
                        <div key={label} style={{ display: "contents" }}>
                            <dt>{label}</dt>
                            <dd>{value || "—"}</dd>
                        </div>
                    ))}
                </dl>
            </section>
            <section className="stack-sm" aria-labelledby="history-heading">
                <h3 id="history-heading">Medical history</h3>
                {patient.medicalHistory?.length ? (
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                        {patient.medicalHistory.map((item, index) => (
                            <li key={item._id || index} className="list-item">
                                <div className="stack-sm" style={{ gap: 2 }}>
                                    <strong>{item.condition}</strong>
                                    {item.notes && <span className="subtle">{item.notes}</span>}
                                </div>
                                <span className="subtle">
                                    {item.diagnosedDate ? `Since ${formatDate(item.diagnosedDate)}` : ""}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="muted">No conditions recorded.</p>
                )}
            </section>
        </div>
    );
};

const ReportRow = ({ report }) => {
    const [opening, setOpening] = useState(false);
    const [error, setError] = useState(null);
    const flagged = (report.analysis?.labResults || []).filter((r) => ["HIGH", "LOW"].includes(r.flag));

    const open = async () => {
        setOpening(true);
        setError(null);
        try {
            await openProtectedFile(report.fileUrl);
        } catch (err) {
            setError(err.status === 403 || err.status === 404
                ? "You no longer have access to this file."
                : err.message);
        } finally {
            setOpening(false);
        }
    };

    return (
        <li className="list-item" style={{ flexWrap: "wrap" }}>
            <div className="stack-sm" style={{ gap: 2, minWidth: 0, flex: "1 1 240px" }}>
                <strong>{report.title}</strong>
                <span className="subtle">
                    {humanize(report.reportType)} · {formatDate(report.reportDate)}
                </span>
                {report.description && <span className="subtle">{report.description}</span>}
                {flagged.length > 0 && (
                    <div className="dr-facts" aria-label="Out-of-range results">
                        {flagged.map((result) => (
                            <Badge key={result.name} tone="danger">
                                {result.name}: {result.value} {result.unit} ({humanize(result.flag)})
                            </Badge>
                        ))}
                    </div>
                )}
                {error && <span className="error" role="alert" style={{ color: "var(--danger-600)" }}>{error}</span>}
            </div>
            {report.source === "UPLOAD" ? (
                <Button size="sm" variant="secondary" loading={opening} onClick={open}>
                    <Eye size={16} aria-hidden /> Open file
                </Button>
            ) : (
                <a
                    href={report.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary btn-sm"
                >
                    <ExternalLink size={16} aria-hidden /> Open link
                </a>
            )}
        </li>
    );
};

const Reports = ({ reports }) =>
    reports.length === 0 ? (
        <EmptyState icon={FileText} title="No reports uploaded" />
    ) : (
        <div className="stack-sm">
            <p className="subtle">Opening a file is recorded in the patient's access log.</p>
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {reports.map((report) => (
                    <ReportRow key={report._id} report={report} />
                ))}
            </ul>
        </div>
    );

const Prescriptions = ({ prescriptions }) =>
    prescriptions.length === 0 ? (
        <EmptyState icon={FileText} title="No prescriptions on record" />
    ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {prescriptions.map((rx) => (
                <li key={rx._id} className="list-item" style={{ flexWrap: "wrap" }}>
                    <div className="stack-sm" style={{ gap: 2, minWidth: 0, flex: "1 1 260px" }}>
                        <strong>{rx.diagnosis}</strong>
                        <span className="subtle">
                            {formatDate(rx.prescriptionDate)}
                            {rx.doctorId?.specialization ? ` · ${rx.doctorId.specialization}` : ""}
                        </span>
                        <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                            {rx.medicines.map((m, index) => (
                                <li key={m._id || index}>
                                    <strong>{m.name}</strong> {m.dosage} · {m.frequency} · {m.duration}
                                    {m.instructions ? <span className="subtle"> · {m.instructions}</span> : null}
                                </li>
                            ))}
                        </ul>
                    </div>
                    <StatusBadge status={rx.status} />
                </li>
            ))}
        </ul>
    );

const Appointments = ({ appointments }) =>
    appointments.length === 0 ? (
        <EmptyState icon={FileText} title="No appointments on record" />
    ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {appointments.map((a) => (
                <li key={a._id} className="list-item" style={{ flexWrap: "wrap" }}>
                    <div className="stack-sm" style={{ gap: 2, minWidth: 0, flex: "1 1 260px" }}>
                        <strong>{a.reason}</strong>
                        <span className="subtle">
                            {formatDateTime(a.appointmentDate)}
                            {a.doctorId?.specialization ? ` · ${a.doctorId.specialization}` : ""}
                            {a.hospitalId?.hospitalName ? ` · ${a.hospitalId.hospitalName}` : ""}
                        </span>
                        {a.doctorNotes && <span className="subtle">Notes: {a.doctorNotes}</span>}
                    </div>
                    <StatusBadge status={a.status} />
                </li>
            ))}
        </ul>
    );

const RecordContent = ({ patientId }) => {
    const queryClient = useQueryClient();
    const [tab, setTab] = useState("overview");

    const record = useQuery({
        queryKey: keys.patient(patientId),
        queryFn: () => api(`/doctors/patients/${patientId}`),
        retry: (count, error) => ![400, 403, 404].includes(error.status) && count < 2,
        staleTime: 60000,
    });

    const revoked = record.error?.status === 403;

    // Consent ended: drop the patient from the list too.
    useEffect(() => {
        if (revoked) queryClient.invalidateQueries({ queryKey: keys.patients });
    }, [revoked, queryClient]);

    if (record.isPending) return <Spinner label="Opening record…" />;

    if (revoked) {
        return (
            <Card>
                <EmptyState
                    icon={Lock}
                    title="You no longer have access to this record"
                    description="The patient's consent has expired or been withdrawn. Ask the patient to share their records again if you need them."
                    action={
                        <Link to="/doctor/patients" className="btn btn-secondary">
                            Back to my patients
                        </Link>
                    }
                />
            </Card>
        );
    }

    if (record.isError) return <ErrorState error={record.error} onRetry={() => record.refetch()} />;

    const { grant, patient, reports, prescriptions, appointments, trends } = record.data;
    const has = (scope) => grant.scopes.includes(scope);
    const count = (list) => (list ? ` (${list.length})` : "");

    const tabs = [
        { value: "overview", label: "Overview" },
        { value: "reports", label: `Reports${count(reports)}` },
        { value: "prescriptions", label: `Prescriptions${count(prescriptions)}` },
        { value: "appointments", label: `Appointments${count(appointments)}` },
        { value: "trends", label: "Lab trends" },
        { value: "vitals", label: "Vitals" },
        { value: "medicines", label: "Medicines" },
    ];

    return (
        <div className="stack">
            <div className="row-between" style={{ alignItems: "flex-start" }}>
                <div className="stack-sm">
                    <h2 style={{ fontSize: "1.4rem" }}>{patient.name}</h2>
                    {patientFacts(patient).length > 0 && (
                        <span className="muted">{patientFacts(patient).join(" · ")}</span>
                    )}
                </div>
                <div className="stack-sm" style={{ alignItems: "flex-end" }}>
                    <ExpiryBadge expiresAt={grant.expiresAt} />
                    <FhirExportButton patientId={patientId} />
                </div>
            </div>

            <Alert tone="info" icon={ShieldCheck} title="Shared with you by the patient">
                <div className="stack-sm">
                    <div className="dr-facts">
                        {grant.scopes.map((scope) => (
                            <Badge key={scope} tone="brand">{SCOPE_LABELS[scope] || scope}</Badge>
                        ))}
                    </div>
                    <span className="subtle">
                        Until {formatDateTime(grant.expiresAt)}
                        {grant.purpose ? ` · ${grant.purpose}` : ""}. Each time you open this record it is
                        logged and visible to the patient.
                    </span>
                </div>
            </Alert>

            {has("PROFILE") && <Allergies allergies={patient.allergies} />}

            <Card>
                <div className="stack">
                    <div className="dr-shrink">
                        <Tabs tabs={tabs} value={tab} onChange={setTab} label="Record sections" />
                    </div>
                    <div role="tabpanel" aria-label={tabs.find((t) => t.value === tab).label}>
                        {tab === "overview" && (has("PROFILE") ? <Overview patient={patient} /> : <NotShared what="Profile" />)}
                        {tab === "reports" && (reports ? <Reports reports={reports} /> : <NotShared what="Reports" />)}
                        {tab === "prescriptions" &&
                            (prescriptions ? <Prescriptions prescriptions={prescriptions} /> : <NotShared what="Prescriptions" />)}
                        {tab === "trends" && (reports ? <LabTrends trends={trends} /> : <NotShared what="Reports" />)}
                        {tab === "vitals" && (has("VITALS") ? <PatientVitals patientId={patientId} /> : <NotShared what="Vitals" />)}
                        {tab === "medicines" &&
                            (has("PRESCRIPTIONS") ? <PatientAdherence patientId={patientId} /> : <NotShared what="Prescriptions" />)}
                        {tab === "appointments" &&
                            (appointments ? <Appointments appointments={appointments} /> : <NotShared what="Appointments" />)}
                    </div>
                </div>
            </Card>
        </div>
    );
};

export const PatientRecordPage = () => {
    const { patientId } = useParams();

    return (
        <>
            <PageHeader
                title="Patient record"
                actions={
                    <Link to="/doctor/patients" className="btn btn-ghost">
                        <ArrowLeft size={16} aria-hidden /> My patients
                    </Link>
                }
            />
            <ProfileGate>{() => <RecordContent key={patientId} patientId={patientId} />}</ProfileGate>
        </>
    );
};
