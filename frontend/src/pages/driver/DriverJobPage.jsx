import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { humanize } from "../../lib/format";
import { useSocketEvent } from "../../lib/useSocketEvent";
import socket from "../../socket";
import { Alert, Badge, Button, EmptyState, ErrorState, Modal, Spinner, StatusBadge } from "../../components/ui";
import { realCoordinates, telLink } from "../hospital/hospitalApi";
import { DriverMap } from "./DriverMap";
import { hasGeolocation, useGpsSharing } from "./useGpsSharing";

const ASSIGNMENT_KEY = ["driver", "assignment"];
const POLL_MS = 15000;

// The driver's four taps, in order. Each is allowed only from `from`.
const STEPS = [
    { status: "ARRIVING", label: "Arriving", hint: "Almost at the patient", from: "AMBULANCE_DISPATCHED" },
    { status: "PATIENT_PICKED_UP", label: "Picked up", hint: "Patient is on board", from: "ARRIVING" },
    { status: "HOSPITAL_ARRIVED", label: "At hospital", hint: "Reached the hospital", from: "PATIENT_PICKED_UP" },
    { status: "COMPLETED", label: "Complete", hint: "Handed over, job done", from: "HOSPITAL_ARRIVED", confirm: true },
];
const ORDER = ["AMBULANCE_ASSIGNED", "AMBULANCE_DISPATCHED", ...STEPS.map((s) => s.status)];

const HEADLINES = {
    AMBULANCE_ASSIGNED: { tone: "warning", title: "New job assigned", detail: "Get ready. Your hospital will dispatch you." },
    AMBULANCE_DISPATCHED: { tone: "danger", title: "Drive to the patient", detail: "Tap Arriving when you are close." },
    ARRIVING: { tone: "danger", title: "Arriving at the patient", detail: "Tap Picked up once the patient is on board." },
    PATIENT_PICKED_UP: { tone: "info", title: "Patient on board", detail: "Drive to the hospital." },
    HOSPITAL_ARRIVED: { tone: "success", title: "At the hospital", detail: "Hand over the patient, then tap Complete." },
};

const directionsLink = ([lng, lat]) =>
    `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;

const etaText = (minutes, target) =>
    minutes ? `About ${minutes} min to the ${target === "HOSPITAL" ? "hospital" : "patient"}` : null;

// Live GPS indicator. Remounted by the parent (key) to retry.
const GpsPanel = ({ active, paused, onTogglePause, onRetry, onSent }) => {
    const gps = useGpsSharing({ active: active && !paused, onSent });

    if (!hasGeolocation) {
        return (
            <Alert tone="danger" icon={LocateOff} title="This browser can't share GPS">
                The patient and hospital won&apos;t see you moving. Use Chrome or Safari on your phone.
            </Alert>
        );
    }

    if (!active) {
        return (
            <div className="gps-indicator gps-off" role="status">
                <LocateOff size={20} aria-hidden />
                <span>
                    <strong>GPS sharing off</strong> · starts automatically when you are dispatched
                </span>
            </div>
        );
    }

    if (gps.phase === "denied") {
        return (
            <div className="stack-sm" role="alert">
                <div className="gps-indicator gps-error">
                    <LocateOff size={20} aria-hidden />
                    <strong>GPS blocked</strong>
                </div>
                <p>{gps.error}</p>
                <Button onClick={onRetry} variant="secondary">
                    <RefreshCw size={18} aria-hidden /> Try again
                </Button>
            </div>
        );
    }

    return (
        <div className="stack-sm">
            <div className={`gps-indicator ${paused ? "gps-off" : gps.phase === "sharing" ? "gps-on" : "gps-wait"}`} role="status">
                {paused ? <LocateOff size={20} aria-hidden /> : <LocateFixed size={20} aria-hidden />}
                <span>
                    <strong>{paused ? "GPS sharing paused" : "GPS sharing on"}</strong>
                    {!paused &&
                        (gps.lastSentAt
                            ? ` · last sent ${gps.lastSentAt.toLocaleTimeString("en-IN")}${gps.accuracy ? ` (±${gps.accuracy} m)` : ""}`
                            : " · waiting for a GPS fix…")}
                </span>
            </div>
            {!paused && gps.error && <p className="subtle" role="alert">{gps.error}</p>}
            <Button variant={paused ? "primary" : "ghost"} size="sm" onClick={onTogglePause} aria-pressed={paused}>
                {paused ? "Resume GPS sharing" : "Pause GPS sharing"}
            </Button>
            {!paused && <p className="subtle">Keep this screen open so your location keeps updating.</p>}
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
    const currentIndex = ORDER.indexOf(job.status);

    return (
        <ol className="driver-steps" aria-label="Trip progress">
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
                                <span>{step.label}</span>
                                <span className="driver-step-hint">{done ? "Done" : step.hint}</span>
                            </span>
                        </Button>
                    </li>
                );
            })}
        </ol>
    );
};

const IdleCard = ({ ambulance }) => (
    <div className="card stack" style={{ alignItems: "center", textAlign: "center" }}>
        <EmptyState
            icon={Clock}
            title="No job right now"
            description="This screen updates by itself. When your hospital assigns an emergency it appears here straight away."
        />
        {ambulance.hospital?.phone && (
            <a href={telLink(ambulance.hospital.phone)} className="btn btn-secondary">
                <Phone size={18} aria-hidden /> Call {ambulance.hospital.hospitalName || "hospital"}
            </a>
        )}
    </div>
);

export const DriverJobPage = () => {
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

    if (assignment.isPending) return <Spinner label="Loading your job…" />;

    if (assignment.error?.status === 404) {
        return (
            <div className="card">
                <EmptyState
                    icon={Ambulance}
                    title="No ambulance is linked to this login"
                    description="Ask your hospital's emergency desk to link your driver login to an ambulance."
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
    const ambulancePosition = sameJobEta?.coordinates || ambulance.currentLocation?.coordinates;
    const allergies = (job?.patient?.allergies || []).filter(Boolean);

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
                        <Badge tone="success"><Wifi size={14} aria-hidden /> Live</Badge>
                    ) : (
                        <Badge tone="warning"><WifiOff size={14} aria-hidden /> Offline · checking every 15 s</Badge>
                    )}
                </div>
            </header>

            {assignment.isError && (
                <Alert tone="warning" title="Couldn't refresh">
                    Showing the last update. Retrying automatically. ({assignment.error.message})
                </Alert>
            )}

            {!job ? (
                <IdleCard ambulance={ambulance} />
            ) : (
                <>
                    <div className={`alert alert-${headline?.tone || "info"} driver-headline`} role="status" aria-live="assertive" aria-atomic="true">
                        <Ambulance size={28} aria-hidden />
                        <div className="stack-sm" style={{ gap: 2 }}>
                            <strong>{headline?.title || humanize(job.status)}</strong>
                            {headline?.detail && <span>{headline.detail}</span>}
                            {etaText(etaMinutes, etaTarget) && (
                                <span className="driver-eta">
                                    {etaText(etaMinutes, etaTarget)}
                                    <span className="subtle"> · estimate (straight line at 30 km/h, not live traffic)</span>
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
                            <Navigation size={20} aria-hidden /> Navigate to {heading === "HOSPITAL" ? "hospital" : "patient"}
                        </a>
                    )}

                    <section className="card card-tight stack-sm" aria-label="GPS sharing">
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

                    <section className="stack-sm" aria-label="Trip status">
                        {job.status === "AMBULANCE_ASSIGNED" && (
                            <p className="subtle">The buttons unlock once your hospital dispatches you.</p>
                        )}
                        <StatusButtons job={job} pending={advance.isPending} onStep={onStep} />
                        {advance.error && !confirmStep && (
                            <p role="alert" className="driver-error">Couldn&apos;t update: {advance.error.message}</p>
                        )}
                    </section>

                    <section className="card card-tight stack" aria-label="Patient">
                        <div className="row-between" style={{ alignItems: "flex-start" }}>
                            <div className="stack-sm" style={{ gap: 2 }}>
                                <strong style={{ fontSize: "1.2rem" }}>{job.patient.name || "Patient"}</strong>
                                <span className="muted">{humanize(job.emergencyType || "MEDICAL")}</span>
                            </div>
                            <div className="stack-sm" style={{ gap: 0, alignItems: "flex-end" }}>
                                <span className="subtle">Blood group</span>
                                <strong style={{ fontSize: "1.3rem" }}>{job.patient.bloodGroup || "Unknown"}</strong>
                            </div>
                        </div>
                        {job.description && <p><strong>Reported:</strong> {job.description}</p>}
                        {allergies.length > 0 ? (
                            <div className="driver-allergies row" style={{ gap: "var(--space-2)" }}>
                                <ShieldAlert size={18} aria-hidden />
                                <span>ALLERGIES: {allergies.join(", ")}</span>
                            </div>
                        ) : (
                            <span className="subtle">Allergies: none recorded</span>
                        )}
                        <div className="stack-sm">
                            <CallLink phone={job.patient.phone}>Call patient</CallLink>
                            <CallLink phone={job.patient.emergencyContact?.phone}>
                                Call {job.patient.emergencyContact?.name || "emergency contact"}
                                {job.patient.emergencyContact?.relationship ? ` (${job.patient.emergencyContact.relationship})` : ""}
                            </CallLink>
                            <CallLink phone={job.hospital?.phone}>Call {job.hospital?.hospitalName || "hospital"}</CallLink>
                        </div>
                    </section>

                    <section className="card card-tight" aria-label="Map">
                        <DriverMap
                            patient={job.patientLocation?.coordinates}
                            ambulance={ambulancePosition}
                            hospital={job.hospital?.location?.coordinates}
                        />
                    </section>
                </>
            )}

            <p className="subtle">
                Last checked {assignment.dataUpdatedAt ? new Date(assignment.dataUpdatedAt).toLocaleTimeString("en-IN") : "—"}.
                Updates arrive live, with a check every 15 seconds as a backup.
            </p>

            {confirmStep && (
                <Modal
                    title="Complete this job?"
                    onClose={() => !advance.isPending && setConfirmStep(null)}
                    footer={
                        <>
                            <Button variant="secondary" onClick={() => setConfirmStep(null)} disabled={advance.isPending}>
                                Go back
                            </Button>
                            <Button loading={advance.isPending} onClick={() => advance.mutate(confirmStep.status)}>
                                Complete job
                            </Button>
                        </>
                    }
                >
                    <p>Only complete once the patient has been handed over to the hospital team. Your ambulance becomes available for the next job.</p>
                    {advance.error && <p role="alert" className="driver-error">{advance.error.message}</p>}
                </Modal>
            )}
        </div>
    );
};
