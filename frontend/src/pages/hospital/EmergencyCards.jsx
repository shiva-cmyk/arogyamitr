import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
    Ambulance,
    Check,
    CheckCircle2,
    MapPin,
    Phone,
    ShieldAlert,
    Siren,
    X,
} from "lucide-react";

import { api } from "../../lib/api";
import { ageFrom, formatTime, humanize } from "../../lib/format";
import { Badge, Button, EmptyState, Modal, Spinner, StatusBadge } from "../../components/ui";
import { ConfirmDialog } from "./ConfirmDialog";
import { GpsShare } from "./GpsShare";
import { MiniMap } from "./MiniMap";
import {
    AMBULANCES_KEY,
    INBOX_KEY,
    distanceKm,
    formatDistance,
    formatElapsed,
    mapsLink,
    telLink,
    useAmbulances,
    useNow,
    useStableCallback,
} from "./hospitalApi";

// Errors meaning "this card is stale": refresh the inbox so it disappears
// or moves, and tell the user why.
const STALE_STATUSES = [403, 404, 409];

const patientName = (emergency) => emergency.patientId?.userId?.name || "Unknown patient";

// Live timer that turns amber after 2 minutes and red after 5.
const Elapsed = ({ since, label }) => {
    const now = useNow(1000);
    const minutes = (now - new Date(since).getTime()) / 60000;
    const tone = minutes >= 5 ? "elapsed-danger" : minutes >= 2 ? "elapsed-warning" : "";

    return (
        <div className="stack-sm" style={{ gap: 2, alignItems: "flex-end" }}>
            <span className={`elapsed ${tone}`}>{formatElapsed(since, now)}</span>
            <span className="subtle">{label}</span>
        </div>
    );
};

// Time left to answer before the SOS escalates to the next hospital.
// `skewMs` is server minus browser clock, so it matches the server's sweep.
const OfferCountdown = ({ expiresAt, skewMs = 0 }) => {
    const now = useNow(1000);
    const expires = new Date(expiresAt).getTime();

    if (!expiresAt || Number.isNaN(expires)) return null;

    const left = Math.ceil((expires - (now + skewMs)) / 1000);

    if (left <= 0) {
        return (
            <p className="offer-countdown offer-countdown-over" role="status">
                Time&apos;s up: passing to the next hospital unless you accept now.
            </p>
        );
    }

    const urgent = left <= 15;

    return (
        <p className={`offer-countdown ${urgent ? "offer-countdown-urgent" : ""}`}>
            <span aria-hidden>Answer within </span>
            <span className="mono" aria-hidden>
                {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
            </span>
            {/* Announced once a minute and in the final 15 s, not every tick. */}
            <span className="visually-hidden" aria-live="polite">
                {urgent || left % 60 === 0 ? `${left} seconds left to answer before this SOS goes to the next hospital` : ""}
            </span>
        </p>
    );
};

// Estimated arrival, always labelled as an estimate.
const EtaLine = ({ emergency }) =>
    emergency.etaMinutes ? (
        <p style={{ fontWeight: 700 }}>
            ETA about {emergency.etaMinutes} min to the {emergency.etaTarget === "HOSPITAL" ? "hospital" : "patient"}{" "}
            <span className="subtle" style={{ fontWeight: 400 }}>(estimate: straight line at 30 km/h)</span>
        </p>
    ) : null;

// What an emergency team needs before the patient arrives.
const PatientSummary = ({ patient, raisedBy }) => {
    const user = patient?.userId || {};
    const age = ageFrom(patient?.dateOfBirth);
    const allergies = (patient?.allergies || []).filter(Boolean);
    const conditions = (patient?.medicalHistory || []).map((h) => h?.condition).filter(Boolean);
    const contact = patient?.emergencyContact;

    return (
        <div className="stack-sm">
            <div className="row" style={{ gap: "var(--space-2)" }}>
                <strong style={{ fontSize: "1.15rem" }}>{user.name || "Unknown patient"}</strong>
                <span className="muted">
                    {[age !== null ? `${age} yrs` : null, patient?.gender ? humanize(patient.gender) : null]
                        .filter(Boolean)
                        .join(" · ") || "Age/gender not recorded"}
                </span>
            </div>

            {raisedBy?.name && (
                <div className="alert alert-info" role="note">
                    <span>
                        Raised by <strong>{raisedBy.name}</strong> for {user.name || "this patient"}
                        {raisedBy.phone && (
                            <>
                                {" · "}
                                <a href={telLink(raisedBy.phone)}>
                                    <Phone size={13} aria-hidden /> {raisedBy.phone}
                                </a>
                            </>
                        )}
                        . The location is the guardian's phone.
                    </span>
                </div>
            )}

            {allergies.length > 0 ? (
                <div className="allergy-box row" style={{ gap: "var(--space-2)" }}>
                    <ShieldAlert size={18} aria-hidden />
                    <span>ALLERGIES: {allergies.join(", ")}</span>
                </div>
            ) : (
                <span className="subtle">Allergies: none recorded</span>
            )}

            <dl className="fact-grid">
                <div>
                    <dt>Blood group</dt>
                    <dd style={{ fontSize: "1.1rem" }}>{patient?.bloodGroup || "Unknown"}</dd>
                </div>
                <div>
                    <dt>Conditions</dt>
                    <dd>{conditions.length ? conditions.join(", ") : "None recorded"}</dd>
                </div>
                <div>
                    <dt>Patient phone</dt>
                    <dd>{user.phone ? <a href={telLink(user.phone)}>{user.phone}</a> : "—"}</dd>
                </div>
                <div>
                    <dt>Emergency contact</dt>
                    <dd>
                        {contact?.name || contact?.phone ? (
                            <>
                                {contact.name}
                                {contact.relationship && <span className="muted"> ({contact.relationship})</span>}
                                {contact.phone && (
                                    <>
                                        <br />
                                        <a href={telLink(contact.phone)}>
                                            <Phone size={13} aria-hidden /> {contact.phone}
                                        </a>
                                    </>
                                )}
                            </>
                        ) : (
                            "—"
                        )}
                    </dd>
                </div>
            </dl>
        </div>
    );
};

const LocationBlock = ({ emergency, hospitalCoordinates, ambulanceCoordinates }) => {
    const patientCoordinates = emergency.patientLocation?.coordinates;
    const km = distanceKm(hospitalCoordinates, patientCoordinates);

    return (
        <div className="stack-sm">
            <div className="row-between">
                <span className="row" style={{ gap: 6, fontWeight: 600 }}>
                    <MapPin size={16} aria-hidden /> {formatDistance(km)}
                </span>
                {patientCoordinates && (
                    <a href={mapsLink(patientCoordinates)} target="_blank" rel="noopener noreferrer">
                        Open directions
                    </a>
                )}
            </div>
            <MiniMap
                patient={patientCoordinates}
                hospital={hospitalCoordinates}
                ambulance={ambulanceCoordinates}
            />
        </div>
    );
};

// ---------- Incoming ----------

export const IncomingCard = ({ emergency, hospitalCoordinates, clockSkewMs, notify }) => {
    const queryClient = useQueryClient();
    const [confirmReject, setConfirmReject] = useState(false);
    const name = patientName(emergency);

    const respond = useMutation({
        mutationFn: (action) =>
            api(`/emergencies/${emergency._id}/respond`, { method: "PUT", body: { action } }),
        onSuccess: (_, action) => {
            setConfirmReject(false);
            notify(
                action === "ACCEPT" ? "success" : "info",
                action === "ACCEPT"
                    ? `Accepted SOS for ${name}. Next: assign an ambulance.`
                    : `Declined SOS for ${name}. It has been passed to the next nearest hospital.`
            );
            // Keep the buttons disabled until the inbox shows the new state.
            return queryClient.invalidateQueries({ queryKey: INBOX_KEY });
        },
        onError: (error) => {
            if (STALE_STATUSES.includes(error.status)) {
                setConfirmReject(false);
                notify(
                    "warning",
                    error.status === 403
                        ? `The SOS for ${name} is no longer offered to your hospital.`
                        : `The SOS for ${name} was already answered or has changed: ${error.message}`
                );
                queryClient.invalidateQueries({ queryKey: INBOX_KEY });
            }
        },
    });

    const busy = respond.isPending;
    const inlineError = respond.error && !STALE_STATUSES.includes(respond.error.status) && !confirmReject;

    return (
        <article className="card card-tight sos-card stack" aria-label={`Incoming SOS from ${name}`}>
            <div className="row-between" style={{ alignItems: "flex-start" }}>
                <div className="stack-sm">
                    <span className="row" style={{ gap: 6, color: "var(--danger-600)", fontWeight: 800 }}>
                        <Siren size={20} aria-hidden /> INCOMING SOS
                    </span>
                    <Badge tone="danger">{humanize(emergency.emergencyType || "MEDICAL")}</Badge>
                </div>
                <Elapsed since={emergency.createdAt} label="waiting" />
            </div>

            <OfferCountdown expiresAt={emergency.offerExpiresAt} skewMs={clockSkewMs} />

            {emergency.description && (
                <p style={{ fontSize: "1.05rem" }}>
                    <strong>Reported:</strong> {emergency.description}
                </p>
            )}

            <PatientSummary patient={emergency.patientId} raisedBy={emergency.raisedBy} />
            <LocationBlock emergency={emergency} hospitalCoordinates={hospitalCoordinates} />

            {inlineError && (
                <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                    {respond.error.message}
                </p>
            )}

            <div className="grid-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
                <Button
                    size="lg"
                    block
                    loading={busy && respond.variables === "ACCEPT"}
                    disabled={busy}
                    onClick={() => respond.mutate("ACCEPT")}
                >
                    <Check size={20} aria-hidden /> Accept
                </Button>
                <Button
                    size="lg"
                    block
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                        respond.reset();
                        setConfirmReject(true);
                    }}
                >
                    <X size={20} aria-hidden /> Reject
                </Button>
            </div>

            {confirmReject && (
                <ConfirmDialog
                    title={`Decline SOS from ${name}?`}
                    confirmLabel="Decline and pass on"
                    pending={busy}
                    error={respond.error}
                    onConfirm={() => respond.mutate("REJECT")}
                    onClose={() => setConfirmReject(false)}
                >
                    <p>
                        The request will be <strong>passed immediately to the next nearest verified hospital</strong>.
                        If no other hospital is available, the patient is told to call 108 / 112.
                    </p>
                    <p className="muted">You can&apos;t take it back once declined.</p>
                </ConfirmDialog>
            )}
        </article>
    );
};

// ---------- Active ----------

const STEPS = [
    { status: "HOSPITAL_ACCEPTED", label: "Accepted", at: "hospitalAcceptedAt" },
    { status: "AMBULANCE_ASSIGNED", label: "Ambulance assigned", at: "ambulanceAssignedAt" },
    { status: "AMBULANCE_DISPATCHED", label: "Dispatched", at: "ambulanceDispatchedAt" },
    { status: "ARRIVING", label: "Arriving", at: "arrivingAt" },
    { status: "PATIENT_PICKED_UP", label: "Picked up", at: "patientPickedUpAt" },
    { status: "HOSPITAL_ARRIVED", label: "At hospital", at: "hospitalArrivedAt" },
    { status: "COMPLETED", label: "Completed", at: "completedAt" },
];

// The single next action for each status.
const NEXT_ACTION = {
    HOSPITAL_ACCEPTED: { kind: "assign", label: "Assign ambulance", done: "Ambulance assigned" },
    AMBULANCE_ASSIGNED: { kind: "dispatch", label: "Dispatch ambulance", done: "Ambulance dispatched" },
    AMBULANCE_DISPATCHED: { kind: "status", status: "ARRIVING", label: "Ambulance arriving at patient", done: "Marked arriving" },
    ARRIVING: { kind: "status", status: "PATIENT_PICKED_UP", label: "Patient picked up", done: "Patient picked up" },
    PATIENT_PICKED_UP: { kind: "status", status: "HOSPITAL_ARRIVED", label: "Arrived at hospital", done: "Arrived at hospital" },
    HOSPITAL_ARRIVED: { kind: "status", status: "COMPLETED", label: "Complete emergency", done: "Emergency completed", confirm: true },
};

const StepTrail = ({ emergency }) => {
    const currentIndex = STEPS.findIndex((s) => s.status === emergency.status);

    return (
        <ol className="steps" aria-label="Progress">
            {STEPS.map((step, index) => {
                const done = index < currentIndex;
                const current = index === currentIndex;
                return (
                    <li
                        key={step.status}
                        className={`step ${done ? "step-done" : ""} ${current ? "step-current" : ""}`}
                        aria-current={current ? "step" : undefined}
                    >
                        {done && <Check size={12} aria-hidden />}
                        {step.label}
                        {(done || current) && emergency[step.at] && (
                            <span style={{ fontWeight: 400 }}>{formatTime(emergency[step.at])}</span>
                        )}
                    </li>
                );
            })}
        </ol>
    );
};

const AssignAmbulanceDialog = ({ name, pending, error, onAssign, onClose }) => {
    const ambulances = useAmbulances({ refetchOnMount: "always" });
    const [choice, setChoice] = useState("");
    const close = useStableCallback(() => !pending && onClose());
    const available = (ambulances.data || []).filter((a) => a.status === "AVAILABLE");

    return (
        <Modal
            title={`Assign ambulance for ${name}`}
            onClose={close}
            footer={
                <>
                    <Button variant="secondary" onClick={close} disabled={pending}>
                        Cancel
                    </Button>
                    <Button loading={pending} disabled={!choice} onClick={() => onAssign(choice)}>
                        Assign
                    </Button>
                </>
            }
        >
            {ambulances.isPending ? (
                <Spinner label="Loading ambulances…" />
            ) : ambulances.isError ? (
                <p role="alert" style={{ color: "var(--danger-600)" }}>
                    {ambulances.error.message}{" "}
                    <Button size="sm" variant="secondary" onClick={() => ambulances.refetch()}>
                        Retry
                    </Button>
                </p>
            ) : available.length === 0 ? (
                <EmptyState
                    icon={Ambulance}
                    title="No ambulance is available"
                    description="All ambulances are assigned, on a trip or offline."
                    action={<Link to="/hospital/ambulances">Manage ambulances</Link>}
                />
            ) : (
                <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0 }}>
                    <legend className="visually-hidden">Available ambulances</legend>
                    {available.map((a) => (
                        <label key={a._id} className="choice">
                            <input
                                type="radio"
                                name="ambulance"
                                value={a._id}
                                checked={choice === a._id}
                                onChange={() => setChoice(a._id)}
                            />
                            <span className="stack-sm" style={{ gap: 0 }}>
                                <strong className="mono">{a.vehicleNumber}</strong>
                                <span className="muted">
                                    {a.driverName} · {a.driverPhone}
                                </span>
                            </span>
                        </label>
                    ))}
                </fieldset>
            )}
            {error && (
                <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                    {error.message}
                </p>
            )}
        </Modal>
    );
};

export const ActiveCard = ({ emergency, hospitalCoordinates, notify }) => {
    const queryClient = useQueryClient();
    const [dialog, setDialog] = useState(null); // "assign" | "confirm"
    const name = patientName(emergency);
    const ambulance = emergency.ambulanceId && typeof emergency.ambulanceId === "object" ? emergency.ambulanceId : null;
    const next = NEXT_ACTION[emergency.status];

    const step = useMutation({
        mutationFn: ({ kind, status, ambulanceId }) => {
            if (kind === "assign") {
                return api(`/ambulances/${ambulanceId}/assign`, { method: "PUT", body: { emergencyId: emergency._id } });
            }
            if (kind === "dispatch") {
                return api(`/ambulances/${ambulance._id}/dispatch`, { method: "PUT" });
            }
            return api(`/ambulances/${ambulance._id}/status`, { method: "PUT", body: { status } });
        },
        onSuccess: (_, variables) => {
            setDialog(null);
            notify("success", `${name}: ${variables.done}.`);
            return Promise.all([
                queryClient.invalidateQueries({ queryKey: INBOX_KEY }),
                queryClient.invalidateQueries({ queryKey: AMBULANCES_KEY }),
            ]);
        },
        onError: () => {
            // Most failures here mean someone else moved it on; resync.
            queryClient.invalidateQueries({ queryKey: INBOX_KEY });
            queryClient.invalidateQueries({ queryKey: AMBULANCES_KEY });
        },
    });

    const runNext = () => {
        step.reset();
        if (next.kind === "assign") setDialog("assign");
        else if (next.confirm) setDialog("confirm");
        else step.mutate(next);
    };

    const missingAmbulance = next && next.kind !== "assign" && !ambulance;

    return (
        <article className="card card-tight active-card stack" aria-label={`Active emergency for ${name}`}>
            <div className="row-between" style={{ alignItems: "flex-start" }}>
                <div className="stack-sm">
                    <StatusBadge status={emergency.status} />
                    <strong style={{ fontSize: "1.1rem" }}>{name}</strong>
                    <span className="muted">{humanize(emergency.emergencyType || "MEDICAL")}</span>
                </div>
                <Elapsed since={emergency.createdAt} label="since SOS" />
            </div>

            <StepTrail emergency={emergency} />

            <EtaLine emergency={emergency} />

            {next && (
                <div className="stack-sm">
                    <Button
                        size="lg"
                        block
                        loading={step.isPending}
                        disabled={step.isPending || missingAmbulance}
                        onClick={runNext}
                    >
                        {next.kind === "assign" ? <Ambulance size={20} aria-hidden /> : <CheckCircle2 size={20} aria-hidden />}
                        {next.label}
                    </Button>
                    {missingAmbulance && (
                        <span className="subtle">No ambulance on record for this emergency. Refresh to resync.</span>
                    )}
                    {step.error && !dialog && (
                        <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                            Couldn&apos;t update: {step.error.message}
                        </p>
                    )}
                </div>
            )}

            {ambulance && (
                <div className="stack-sm" style={{ borderTop: "1px solid var(--border)", paddingTop: "var(--space-3)" }}>
                    <div className="row-between">
                        <span className="row" style={{ gap: 6 }}>
                            <Ambulance size={18} aria-hidden />
                            <strong className="mono">{ambulance.vehicleNumber}</strong>
                            <StatusBadge status={ambulance.status} />
                        </span>
                        {ambulance.driverPhone && (
                            <a href={telLink(ambulance.driverPhone)}>
                                <Phone size={14} aria-hidden /> {ambulance.driverName || "Driver"}
                            </a>
                        )}
                    </div>
                    {ambulance.status === "ON_TRIP" && <GpsShare ambulance={ambulance} />}
                </div>
            )}

            <details>
                <summary style={{ cursor: "pointer", fontWeight: 600 }}>Patient details and map</summary>
                <div className="stack" style={{ marginTop: "var(--space-3)" }}>
                    {emergency.description && (
                        <p>
                            <strong>Reported:</strong> {emergency.description}
                        </p>
                    )}
                    <PatientSummary patient={emergency.patientId} raisedBy={emergency.raisedBy} />
                    <LocationBlock
                        emergency={emergency}
                        hospitalCoordinates={hospitalCoordinates}
                        ambulanceCoordinates={ambulance?.currentLocation?.coordinates}
                    />
                </div>
            </details>

            {dialog === "assign" && (
                <AssignAmbulanceDialog
                    name={name}
                    pending={step.isPending}
                    error={step.error}
                    onAssign={(ambulanceId) => step.mutate({ ...next, ambulanceId })}
                    onClose={() => setDialog(null)}
                />
            )}

            {dialog === "confirm" && (
                <ConfirmDialog
                    title={`Complete emergency for ${name}?`}
                    tone="primary"
                    confirmLabel="Complete"
                    pending={step.isPending}
                    error={step.error}
                    onConfirm={() => step.mutate(next)}
                    onClose={() => setDialog(null)}
                >
                    <p>
                        This closes the emergency and makes ambulance{" "}
                        <strong className="mono">{ambulance?.vehicleNumber}</strong> available again.
                    </p>
                </ConfirmDialog>
            )}
        </article>
    );
};
