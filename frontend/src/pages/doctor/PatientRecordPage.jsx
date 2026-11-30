import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink, Eye, FileText, Lock, ShieldAlert, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";

import { api, openProtectedFile } from "../../lib/api";
import { formatDate, formatDateTime, formatNumber } from "../../lib/format";
import { genderLabel, reportTypeLabel, resultFlagLabel } from "../../lib/labels";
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
import { keys, patientFacts, scopeLabel } from "./doctorData";
import { LabTrends, PatientVitals } from "./PatientMonitoring";
import { FhirExportButton } from "./FhirExportButton";
import { PreConsultSummary } from "./PreConsultSummary";
import { PatientAdherence } from "./PatientAdherence";

// `what` is a key under doctor:record.notShared.*
const NotShared = ({ what }) => {
    const { t } = useTranslation("doctor");

    return (
        <EmptyState
            icon={Lock}
            title={t(`record.notShared.${what}`)}
            description={t("record.notSharedDescription")}
        />
    );
};

const Allergies = ({ allergies }) => {
    const { t } = useTranslation("doctor");

    return allergies?.length ? (
        <div className="dr-allergies stack-sm" role="note" aria-label={t("record.allergies")}>
            <strong style={{ color: "var(--danger-700)" }}>
                <ShieldAlert size={18} aria-hidden style={{ verticalAlign: "-3px" }} /> {t("record.allergies")}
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
        <Alert tone="info" title={t("record.noAllergiesTitle")}>
            {t("record.noAllergiesBody")}
        </Alert>
    );
};

const bmi = (height, weight) => {
    if (!height || !weight) return null;
    const metres = height / 100;
    return formatNumber(weight / (metres * metres), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
};

const Overview = ({ patient }) => {
    const { t } = useTranslation("doctor");
    const contact = patient.emergencyContact;
    const facts = [
        ["dob", patient.dateOfBirth && formatDate(patient.dateOfBirth)],
        ["gender", patient.gender && genderLabel(patient.gender)],
        ["bloodGroup", patient.bloodGroup],
        ["height", patient.height && t("record.heightValue", { value: patient.height })],
        ["weight", patient.weight && t("record.weightValue", { value: patient.weight })],
        ["bmi", bmi(patient.height, patient.weight)],
        [
            "emergencyContact",
            contact?.name &&
                [contact.name, contact.relationship && `(${contact.relationship})`, contact.phone]
                    .filter(Boolean)
                    .join(" "),
        ],
    ];

    return (
        <div className="grid-2" style={{ alignItems: "start" }}>
            <section className="stack-sm" aria-labelledby="profile-heading">
                <h3 id="profile-heading">{t("record.profileHeading")}</h3>
                <dl className="dr-dl">
                    {facts.map(([key, value]) => (
                        <div key={key} style={{ display: "contents" }}>
                            <dt>{t(`record.facts.${key}`)}</dt>
                            <dd>{value || "—"}</dd>
                        </div>
                    ))}
                </dl>
            </section>
            <section className="stack-sm" aria-labelledby="history-heading">
                <h3 id="history-heading">{t("record.historyHeading")}</h3>
                {patient.medicalHistory?.length ? (
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                        {patient.medicalHistory.map((item, index) => (
                            <li key={item._id || index} className="list-item">
                                <div className="stack-sm" style={{ gap: 2 }}>
                                    <strong>{item.condition}</strong>
                                    {item.notes && <span className="subtle">{item.notes}</span>}
                                </div>
                                <span className="subtle">
                                    {item.diagnosedDate
                                        ? t("record.since", { date: formatDate(item.diagnosedDate) })
                                        : ""}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="muted">{t("record.noConditions")}</p>
                )}
            </section>
        </div>
    );
};

const ReportRow = ({ report }) => {
    const { t } = useTranslation("doctor");
    const [opening, setOpening] = useState(false);
    const [error, setError] = useState(null);
    const flagged = (report.analysis?.labResults || []).filter((r) => ["HIGH", "LOW"].includes(r.flag));

    const open = async () => {
        setOpening(true);
        setError(null);
        try {
            await openProtectedFile(report.fileUrl);
        } catch (err) {
            setError(err.status === 403 || err.status === 404 ? t("record.fileNoAccess") : err.message);
        } finally {
            setOpening(false);
        }
    };

    return (
        <li className="list-item" style={{ flexWrap: "wrap" }}>
            <div className="stack-sm" style={{ gap: 2, minWidth: 0, flex: "1 1 240px" }}>
                <strong>{report.title}</strong>
                <span className="subtle">
                    {reportTypeLabel(report.reportType)} · {formatDate(report.reportDate)}
                </span>
                {report.description && <span className="subtle">{report.description}</span>}
                {flagged.length > 0 && (
                    <div className="dr-facts" aria-label={t("record.outOfRange")}>
                        {flagged.map((result) => (
                            <Badge key={result.name} tone="danger">
                                {t("record.flaggedResult", {
                                    name: result.name,
                                    value: result.value,
                                    unit: result.unit || "",
                                    flag: resultFlagLabel(result.flag),
                                })}
                            </Badge>
                        ))}
                    </div>
                )}
                {error && <span className="error" role="alert" style={{ color: "var(--danger-600)" }}>{error}</span>}
            </div>
            {report.source === "UPLOAD" ? (
                <Button size="sm" variant="secondary" loading={opening} onClick={open}>
                    <Eye size={16} aria-hidden /> {t("record.openFile")}
                </Button>
            ) : (
                <a
                    href={report.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary btn-sm"
                >
                    <ExternalLink size={16} aria-hidden /> {t("record.openLink")}
                </a>
            )}
        </li>
    );
};

const Reports = ({ reports }) => {
    const { t } = useTranslation("doctor");

    return reports.length === 0 ? (
        <EmptyState icon={FileText} title={t("record.noReports")} />
    ) : (
        <div className="stack-sm">
            <p className="subtle">{t("record.fileOpenLogged")}</p>
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {reports.map((report) => (
                    <ReportRow key={report._id} report={report} />
                ))}
            </ul>
        </div>
    );
};

const Prescriptions = ({ prescriptions }) => {
    const { t } = useTranslation("doctor");

    return prescriptions.length === 0 ? (
        <EmptyState icon={FileText} title={t("record.noPrescriptions")} />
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
};

const Appointments = ({ appointments }) => {
    const { t } = useTranslation("doctor");

    return appointments.length === 0 ? (
        <EmptyState icon={FileText} title={t("record.noAppointments")} />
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
                        {a.doctorNotes && (
                            <span className="subtle">{t("record.notes", { notes: a.doctorNotes })}</span>
                        )}
                    </div>
                    <StatusBadge status={a.status} />
                </li>
            ))}
        </ul>
    );
};

const RecordContent = ({ patientId }) => {
    const { t } = useTranslation("doctor");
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

    if (record.isPending) return <Spinner label={t("record.opening")} />;

    if (revoked) {
        return (
            <Card>
                <EmptyState
                    icon={Lock}
                    title={t("record.revokedTitle")}
                    description={t("record.revokedDescription")}
                    action={
                        <Link to="/doctor/patients" className="btn btn-secondary">
                            {t("record.backToPatients")}
                        </Link>
                    }
                />
            </Card>
        );
    }

    if (record.isError) return <ErrorState error={record.error} onRetry={() => record.refetch()} />;

    const { grant, patient, reports, prescriptions, appointments, trends } = record.data;
    const has = (scope) => grant.scopes.includes(scope);
    const withCount = (key, list) =>
        list ? t("record.tabWithCount", { label: t(key), count: list.length }) : t(key);

    const tabs = [
        { value: "overview", label: t("record.tabs.overview") },
        { value: "reports", label: withCount("record.tabs.reports", reports) },
        { value: "prescriptions", label: withCount("record.tabs.prescriptions", prescriptions) },
        { value: "appointments", label: withCount("record.tabs.appointments", appointments) },
        { value: "trends", label: t("record.tabs.trends") },
        { value: "vitals", label: t("record.tabs.vitals") },
        { value: "medicines", label: t("record.tabs.medicines") },
    ];
    const facts = patientFacts(patient, t);

    return (
        <div className="stack">
            <div className="row-between" style={{ alignItems: "flex-start" }}>
                <div className="stack-sm">
                    <h2 style={{ fontSize: "1.4rem" }}>{patient.name}</h2>
                    {facts.length > 0 && <span className="muted">{facts.join(" · ")}</span>}
                </div>
                <div className="stack-sm" style={{ alignItems: "flex-end" }}>
                    <ExpiryBadge expiresAt={grant.expiresAt} />
                    <FhirExportButton patientId={patientId} />
                </div>
            </div>

            <Alert tone="info" icon={ShieldCheck} title={t("record.sharedTitle")}>
                <div className="stack-sm">
                    <div className="dr-facts">
                        {grant.scopes.map((scope) => (
                            <Badge key={scope} tone="brand">{scopeLabel(scope, t)}</Badge>
                        ))}
                    </div>
                    <span className="subtle">
                        {grant.purpose
                            ? t("record.sharedUntilPurpose", {
                                  date: formatDateTime(grant.expiresAt),
                                  purpose: grant.purpose,
                              })
                            : t("record.sharedUntil", { date: formatDateTime(grant.expiresAt) })}
                    </span>
                </div>
            </Alert>

            {has("PROFILE") && <Allergies allergies={patient.allergies} />}

            <PreConsultSummary patientId={patientId} />

            <Card>
                <div className="stack">
                    <div className="dr-shrink">
                        <Tabs tabs={tabs} value={tab} onChange={setTab} label={t("record.sections")} />
                    </div>
                    <div role="tabpanel" aria-label={tabs.find((item) => item.value === tab).label}>
                        {tab === "overview" && (has("PROFILE") ? <Overview patient={patient} /> : <NotShared what="profile" />)}
                        {tab === "reports" && (reports ? <Reports reports={reports} /> : <NotShared what="reports" />)}
                        {tab === "prescriptions" &&
                            (prescriptions ? <Prescriptions prescriptions={prescriptions} /> : <NotShared what="prescriptions" />)}
                        {tab === "trends" && (reports ? <LabTrends trends={trends} /> : <NotShared what="reports" />)}
                        {tab === "vitals" && (has("VITALS") ? <PatientVitals patientId={patientId} /> : <NotShared what="vitals" />)}
                        {tab === "medicines" &&
                            (has("PRESCRIPTIONS") ? <PatientAdherence patientId={patientId} /> : <NotShared what="prescriptions" />)}
                        {tab === "appointments" &&
                            (appointments ? <Appointments appointments={appointments} /> : <NotShared what="appointments" />)}
                    </div>
                </div>
            </Card>
        </div>
    );
};

export const PatientRecordPage = () => {
    const { t } = useTranslation("doctor");
    const { patientId } = useParams();

    return (
        <>
            <PageHeader
                title={t("record.title")}
                actions={
                    <Link to="/doctor/patients" className="btn btn-ghost">
                        <ArrowLeft size={16} aria-hidden /> {t("nav.patients")}
                    </Link>
                }
            />
            <ProfileGate>{() => <RecordContent key={patientId} patientId={patientId} />}</ProfileGate>
        </>
    );
};
