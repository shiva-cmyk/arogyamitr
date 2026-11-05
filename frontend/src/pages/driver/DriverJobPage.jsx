import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
    Ambulance,
    Check,
    Clock,
    LocateFixed,
    LocateOff,
    Navigation,
    Phone,
    RefreshCw,
    ShieldAlert,
    Wifi,
    WifiOff,
} from "lucide-react";

import "./driver.css";
import { api } from "../../lib/api";
import { formatDateParts, formatNumber } from "../../lib/format";
import { bloodGroupLabel, emergencyTypeLabel, statusLabel } from "../../lib/labels";
import { useSocketEvent } from "../../lib/useSocketEvent";
import socket from "../../socket";
import { Alert, Badge, Button, EmptyState, ErrorState, Modal, Spinner, StatusBadge } from "../../components/ui";
import { realCoordinates, telLink } from "../hospital/hospitalApi";
import { DriverMap } from "./DriverMap";
import { hasGeolocation, useGpsSharing } from "./useGpsSharing";

const ASSIGNMENT_KEY = ["driver", "assignment"];
const POLL_MS = 15000;

// Clock time with seconds, in the active language.
const TIME_WITH_SECONDS = { hour: "numeric", minute: "2-digit", second: "2-digit" };
const clockTime = (value) => formatDateParts(value, TIME_WITH_SECONDS);

// The driver's four taps, in order. Each is allowed only from `from`.
const STEPS = [
    { status: "ARRIVING", key: "arriving", from: "AMBULANCE_DISPATCHED" },
    { status: "PATIENT_PICKED_UP", key: "pickedUp", from: "ARRIVING" },
    { status: "HOSPITAL_ARRIVED", key: "atHospital", from: "PATIENT_PICKED_UP" },
    { status: "COMPLETED", key: "complete", from: "HOSPITAL_ARRIVED", confirm: true },
];
const ORDER = ["AMBULANCE_ASSIGNED", "AMBULANCE_DISPATCHED", ...STEPS.map((s) => s.status)];

// Headline per job status: tone + key under `headline.<key>Title/Detail`.
const HEADLINES = {
    AMBULANCE_ASSIGNED: { tone: "warning", key: "assigned" },
    AMBULANCE_DISPATCHED: { tone: "danger", key: "dispatched" },
    ARRIVING: { tone: "danger", key: "arriving" },
    PATIENT_PICKED_UP: { tone: "info", key: "pickedUp" },
    HOSPITAL_ARRIVED: { tone: "success", key: "atHospital" },
};

const directionsLink = ([lng, lat]) =>
    `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;

// Live GPS indicator. Remounted by the parent (key) to retry.
const GpsPanel = ({ active, paused, onTogglePause, onRetry, onSent }) => {
    const { t } = useTranslation("driver");
    const gps = useGpsSharing({ active: active && !paused, onSent });
    const gpsError = gps.errorKey ? t(gps.errorKey) : gps.error;

    if (!hasGeolocation) {
        return (
            <Alert tone="danger" icon={LocateOff} title={t("gps.unsupportedTitle")}>
                {t("gps.unsupportedBody")}
            </Alert>
        );
    }

    if (!active) {
        return (
            <div className="gps-indicator gps-off" role="status">
                <LocateOff size={20} aria-hidden />
                <span>
                    <strong>{t("gps.off")}</strong> · {t("gps.offHint")}
                </span>
            </div>
        );
    }

    if (gps.phase === "denied") {
        return (
            <div className="stack-sm" role="alert">
                <div className="gps-indicator gps-error">
                    <LocateOff size={20} aria-hidden />
                    <strong>{t("gps.blocked")}</strong>
                </div>
                <p>{gpsError}</p>
                <Button onClick={onRetry} variant="secondary">
                    <RefreshCw size={18} aria-hidden /> {t("gps.tryAgain")}
                </Button>
            </div>
        );
    }

    const sentStatus = gps.lastSentAt
        ? gps.accuracy
            ? t("gps.lastSentAccuracy", { time: clockTime(gps.lastSentAt), accuracy: formatNumber(gps.accuracy) })
            : t("gps.lastSent", { time: clockTime(gps.lastSentAt) })
        : t("gps.waitingFix");

    return (
        <div className="stack-sm">
            <div className={`gps-indicator ${paused ? "gps-off" : gps.phase === "sharing" ? "gps-on" : "gps-wait"}`} role="status">
                {paused ? <LocateOff size={20} aria-hidden /> : <LocateFixed size={20} aria-hidden />}
                <span>
                    <strong>{paused ? t("gps.paused") : t("gps.on")}</strong>
                    {!paused && <> · {sentStatus}</>}
                </span>
            </div>
            {!paused && gpsError && <p className="subtle" role="alert">{gpsError}</p>}
            <Button variant={paused ? "primary" : "ghost"} size="sm" onClick={onTogglePause} aria-pressed={paused}>
                {paused ? t("gps.resume") : t("gps.pause")}
            </Button>
            {!paused && <p className="subtle">{t("gps.keepOpen")}</p>}
        </div>
    );
};

const CallLink = ({ phone, children }) =>
    phone ? (
        <a className="btn btn-secondary btn-lg btn-block" href={telLink(phone)}>
            <Phone size={20} aria-hidden /> {children}
        </a>
    ) : null;

const StatusButtons = ({ job, pending, onStep }) => {
    const { t } = useTranslation("driver");
    const currentIndex = ORDER.indexOf(job.status);

    return (
        <ol className="driver-steps" aria-label={t("steps.label")}>
            {STEPS.map((step) => {
                const done = ORDER.indexOf(step.status) <= currentIndex;
                const next = job.status === step.from;

                return (
                    <li key={step.status}>
                        <Button
                            size="lg"
                            block
                            variant={next ? (step.confirm ? "primary" : "danger") : "secondary"}
                            className={`driver-step ${done ? "driver-step-done" : ""}`}
                            disabled={!next || pending}
                            loading={next && pending}
                            aria-current={next ? "step" : undefined}
                            onClick={() => onStep(step)}
                        >
                            {done ? <Check size={22} aria-hidden /> : null}
                            <span className="stack-sm" style={{ gap: 0, alignItems: "flex-start" }}>
                                <span>{t(`steps.${step.key}.label`)}</span>
                                <span className="driver-step-hint">{done ? t("steps.done") : t(`steps.${step.key}.hint`)}</span>
                            </span>
                        </Button>
                    </li>
                );
            })}
        </ol>
    );
};

const IdleCard = ({ ambulance }) => {
    const { t } = useTranslation("driver");
    const hospitalName = ambulance.hospital?.hospitalName;

    return (
        <div className="card stack" style={{ alignItems: "center", textAlign: "center" }}>
            <EmptyState
                icon={Clock}
                title={t("idle.title")}
                description={t("idle.description")}
            />
            {ambulance.hospital?.phone && (
                <a href={telLink(ambulance.hospital.phone)} className="btn btn-secondary">
                    <Phone size={18} aria-hidden />{" "}
                    {hospitalName ? t("call.hospitalNamed", { hospital: hospitalName }) : t("call.hospital")}
                </a>
            )}
        </div>
    );
};

export const DriverJobPage = () => {
    const { t } = useTranslation("driver");
    const queryClient = useQueryClient();
    const [connected, setConnected] = useState(() => socket.connected);
    const [paused, setPaused] = useState(false);
    const [gpsAttempt, setGpsAttempt] = useState(0);
    const [liveEta, setLiveEta] = useState(null);
    const [confirmStep, setConfirmStep] = useState(null);

    const assignment = useQuery({
        queryKey: ASSIGNMENT_KEY,
        queryFn: () => api("/driver/assignment"),
        refetchInterval: POLL_MS,
        refetchIntervalInBackground: true,
        staleTime: 0,
        retry: (count, error) => count < 2 && error?.status !== 404,
    });

    const ambulance = assignment.data?.ambulance;
    const job = assignment.data?.emergency;
    const jobId = job?._id;
    const refresh = () => queryClient.invalidateQueries({ queryKey: ASSIGNMENT_KEY });

    // The server joins drivers to their emergency room; asking again after
    // a new job or a reconnect is harmless and covers any gap.
    useEffect(() => {
        if (jobId && socket.connected) socket.emit("join_emergency", jobId, () => {});
    }, [jobId, connected]);

    useSocketEvent("driver:assignment", refresh);
    useSocketEvent("emergency:status", (payload) => {
        if (!jobId || String(payload?.emergencyId) === String(jobId)) refresh();
    });
    useSocketEvent("connect", () => {
        setConnected(true);
        refresh();
    });
    useSocketEvent("disconnect", () => setConnected(false));

    const advance = useMutation({
        mutationFn: (status) => api("/driver/status", { method: "PUT", body: { status } }),
        onSuccess: () => {
            setConfirmStep(null);
            return refresh();
        },
        onError: () => refresh(),
    });

    const onStep = (step) => {
        advance.reset();
        if (step.confirm) setConfirmStep(step);
        else advance.mutate(step.status);
    };

    if (assignment.isPending) return <Spinner label={t("loading")} />;

    if (assignment.error?.status === 404) {
        return (
            <div className="card">
                <EmptyState
                    icon={Ambulance}
                    title={t("notLinked.title")}
                    description={t("notLinked.description")}
                />
            </div>
        );
    }

    if (assignment.isError && !assignment.data) {
        return <ErrorState error={assignment.error} onRetry={() => assignment.refetch()} />;
    }

    const onTrip = ambulance.status === "ON_TRIP" && Boolean(job);
    const headline = job ? HEADLINES[job.status] : null;
    const heading = job?.status === "PATIENT_PICKED_UP" || job?.status === "HOSPITAL_ARRIVED" ? "HOSPITAL" : "PATIENT";
    const destination = realCoordinates(
        heading === "HOSPITAL" ? job?.hospital?.location?.coordinates : job?.patientLocation?.coordinates
    );
    const sameJobEta = liveEta && liveEta.jobId === jobId && liveEta.status === job?.status ? liveEta : null;
    const etaMinutes = sameJobEta?.etaMinutes ?? job?.etaMinutes;
    const etaTarget = sameJobEta?.etaTarget ?? job?.etaTarget;
    const etaText = etaMinutes
        ? t(etaTarget === "HOSPITAL" ? "eta.toHospital" : "eta.toPatient", { count: etaMinutes })
        : null;
    const ambulancePosition = sameJobEta?.coordinates || ambulance.currentLocation?.coordinates;
    const allergies = (job?.patient?.allergies || []).filter(Boolean);
    const contact = job?.patient?.emergencyContact;
    const contactName = contact?.name || t("patient.emergencyContact");
    const hospitalName = job?.hospital?.hospitalName;

    return (
        <div className="stack driver-page">
            <header className="row-between">
                <div className="stack-sm" style={{ gap: 2 }}>
                    <h1 className="mono" style={{ fontSize: "1.4rem" }}>{ambulance.vehicleNumber}</h1>
                    <span className="subtle">{ambulance.hospital?.hospitalName}</span>
                </div>
                <div className="row" style={{ gap: "var(--space-2)" }}>
                    <StatusBadge status={ambulance.status} />
                    {connected ? (
                        <Badge tone="success"><Wifi size={14} aria-hidden /> {t("connection.live")}</Badge>
                    ) : (
                        <Badge tone="warning"><WifiOff size={14} aria-hidden /> {t("connection.offline")}</Badge>
                    )}
                </div>
            </header>

            {assignment.isError && (
                <Alert tone="warning" title={t("refreshFailed.title")}>
                    {t("refreshFailed.body", { message: assignment.error.message })}
                </Alert>
            )}

            {!job ? (
                <IdleCard ambulance={ambulance} />
            ) : (
                <>
                    <div className={`alert alert-${headline?.tone || "info"} driver-headline`} role="status" aria-live="assertive" aria-atomic="true">
                        <Ambulance size={28} aria-hidden />
                        <div className="stack-sm" style={{ gap: 2 }}>
                            <strong>{headline ? t(`headline.${headline.key}Title`) : statusLabel(job.status)}</strong>
                            {headline && <span>{t(`headline.${headline.key}Detail`)}</span>}
                            {etaText && (
                                <span className="driver-eta">
                                    {etaText}
                                    <span className="subtle"> · {t("eta.note")}</span>
                                </span>
                            )}
                        </div>
                    </div>

                    {destination && (
                        <a
                            className="btn btn-primary btn-lg btn-block"
                            href={directionsLink(destination)}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            <Navigation size={20} aria-hidden />{" "}
                            {heading === "HOSPITAL" ? t("navigate.toHospital") : t("navigate.toPatient")}
                        </a>
                    )}

                    <section className="card card-tight stack-sm" aria-label={t("gps.sectionLabel")}>
                        <GpsPanel
                            key={`${jobId}:${onTrip}:${gpsAttempt}`}
                            active={onTrip}
                            paused={paused}
                            onTogglePause={() => setPaused((p) => !p)}
                            onRetry={() => setGpsAttempt((n) => n + 1)}
                            onSent={(result, coordinates) =>
                                setLiveEta({ jobId, status: job.status, coordinates, etaMinutes: result?.etaMinutes, etaTarget: result?.etaTarget })
                            }
                        />
                    </section>

                    <section className="stack-sm" aria-label={t("steps.sectionLabel")}>
                        {job.status === "AMBULANCE_ASSIGNED" && (
                            <p className="subtle">{t("steps.locked")}</p>
                        )}
                        <StatusButtons job={job} pending={advance.isPending} onStep={onStep} />
                        {advance.error && !confirmStep && (
                            <p role="alert" className="driver-error">{t("steps.updateFailed", { message: advance.error.message })}</p>
                        )}
                    </section>

                    <section className="card card-tight stack" aria-label={t("patient.sectionLabel")}>
                        <div className="row-between" style={{ alignItems: "flex-start" }}>
                            <div className="stack-sm" style={{ gap: 2 }}>
                                <strong style={{ fontSize: "1.2rem" }}>{job.patient.name || t("patient.fallbackName")}</strong>
                                <span className="muted">{emergencyTypeLabel(job.emergencyType || "MEDICAL")}</span>
                            </div>
                            <div className="stack-sm" style={{ gap: 0, alignItems: "flex-end" }}>
                                <span className="subtle">{t("patient.bloodGroup")}</span>
                                <strong style={{ fontSize: "1.3rem" }}>
                                    {job.patient.bloodGroup ? bloodGroupLabel(job.patient.bloodGroup) : t("patient.bloodGroupUnknown")}
                                </strong>
                            </div>
                        </div>
                        {job.description && <p><strong>{t("patient.reported")}</strong> {job.description}</p>}
                        {allergies.length > 0 ? (
                            <div className="driver-allergies row" style={{ gap: "var(--space-2)" }}>
                                <ShieldAlert size={18} aria-hidden />
                                <span>{t("patient.allergies", { list: allergies.join(", ") })}</span>
                            </div>
                        ) : (
                            <span className="subtle">{t("patient.noAllergies")}</span>
                        )}
                        <div className="stack-sm">
                            <CallLink phone={job.patient.phone}>{t("call.patient")}</CallLink>
                            <CallLink phone={contact?.phone}>
                                {contact?.relationship
                                    ? t("call.contactWithRelation", { name: contactName, relationship: contact.relationship })
                                    : t("call.contact", { name: contactName })}
                            </CallLink>
                            <CallLink phone={job.hospital?.phone}>
                                {hospitalName ? t("call.hospitalNamed", { hospital: hospitalName }) : t("call.hospital")}
                            </CallLink>
                        </div>
                    </section>

                    <section className="card card-tight" aria-label={t("map.sectionLabel")}>
                        <DriverMap
                            patient={job.patientLocation?.coordinates}
                            ambulance={ambulancePosition}
                            hospital={job.hospital?.location?.coordinates}
                        />
                    </section>
                </>
            )}

            <p className="subtle">
                {t("lastChecked", { time: assignment.dataUpdatedAt ? clockTime(assignment.dataUpdatedAt) : "—" })}
            </p>

            {confirmStep && (
                <Modal
                    title={t("confirmComplete.title")}
                    onClose={() => !advance.isPending && setConfirmStep(null)}
                    footer={
                        <>
                            <Button variant="secondary" onClick={() => setConfirmStep(null)} disabled={advance.isPending}>
                                {t("confirmComplete.goBack")}
                            </Button>
                            <Button loading={advance.isPending} onClick={() => advance.mutate(confirmStep.status)}>
                                {t("confirmComplete.confirm")}
                            </Button>
                        </>
                    }
                >
                    <p>{t("confirmComplete.body")}</p>
                    {advance.error && <p role="alert" className="driver-error">{advance.error.message}</p>}
                </Modal>
            )}
        </div>
    );
};
