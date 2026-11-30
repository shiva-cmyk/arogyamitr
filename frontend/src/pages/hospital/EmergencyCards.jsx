import { useState } from "react";
import { Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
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
import { ageFrom, formatTime } from "../../lib/format";
import { emergencyTypeLabel, genderLabel } from "../../lib/labels";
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

const patientName = (emergency, t) => emergency.patientId?.userId?.name || t("hospital:shared.unknownPatient");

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
    const { t } = useTranslation("hospital");
    const now = useNow(1000);
    const expires = new Date(expiresAt).getTime();

    if (!expiresAt || Number.isNaN(expires)) return null;

    const left = Math.ceil((expires - (now + skewMs)) / 1000);

    if (left <= 0) {
        return (
            <p className="offer-countdown offer-countdown-over" role="status">
                {t("cards.timeUp")}
            </p>
        );
    }

    const urgent = left <= 15;

    return (
        <p className={`offer-countdown ${urgent ? "offer-countdown-urgent" : ""}`}>
            <span aria-hidden>
                <Trans
                    t={t}
                    i18nKey="cards.answerWithin"
                    values={{ time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` }}
                    components={{ time: <span className="mono" /> }}
                />
            </span>
            {/* Announced once a minute and in the final 15 s, not every tick. */}
            <span className="visually-hidden" aria-live="polite">
                {urgent || left % 60 === 0 ? t("cards.secondsLeft", { count: left }) : ""}
            </span>
        </p>
    );
};

// Estimated arrival, always labelled as an estimate.
const EtaLine = ({ emergency }) => {
    const { t } = useTranslation("hospital");

    return emergency.etaMinutes ? (
        <p style={{ fontWeight: 700 }}>
            {emergency.etaTarget === "HOSPITAL"
                ? t("cards.etaHospital", { count: emergency.etaMinutes })
                : t("cards.etaPatient", { count: emergency.etaMinutes })}{" "}
            <span className="subtle" style={{ fontWeight: 400 }}>{t("cards.etaNote")}</span>
        </p>
    ) : null;
};

// A phone link with its icon; ignores the children Trans passes in.
const PhoneLink = ({ phone }) => (
    <a href={telLink(phone)}>
        <Phone size={13} aria-hidden /> {phone}
    </a>
);

const ageGenderText = (t, age, gender) => {
    if (age !== null && gender) return t("cards.ageGender", { count: age, gender: genderLabel(gender) });
    if (age !== null) return t("cards.age", { count: age });
    if (gender) return genderLabel(gender);
    return t("cards.ageGenderUnknown");
};

// What an emergency team needs before the patient arrives.
const PatientSummary = ({ patient, raisedBy }) => {
    const { t } = useTranslation("hospital");
    const user = patient?.userId || {};
    const age = ageFrom(patient?.dateOfBirth);
    const allergies = (patient?.allergies || []).filter(Boolean);
    const conditions = (patient?.medicalHistory || []).map((h) => h?.condition).filter(Boolean);
    const contact = patient?.emergencyContact;

    return (
        <div className="stack-sm">
            <div className="row" style={{ gap: "var(--space-2)" }}>
                <strong style={{ fontSize: "1.15rem" }}>{user.name || t("shared.unknownPatient")}</strong>
                <span className="muted">{ageGenderText(t, age, patient?.gender)}</span>
            </div>

            {raisedBy?.name && (
                <div className="alert alert-info" role="note">
                    <span>
                        <Trans
                            t={t}
                            i18nKey={raisedBy.phone ? "cards.raisedByPhone" : "cards.raisedBy"}
                            values={{
                                name: raisedBy.name,
                                patient: user.name || t("cards.thisPatient"),
                                phone: raisedBy.phone,
                            }}
                            components={{ strong: <strong />, phone: <PhoneLink phone={raisedBy.phone} /> }}
                        />
                    </span>
                </div>
            )}

            {allergies.length > 0 ? (
                <div className="allergy-box row" style={{ gap: "var(--space-2)" }}>
                    <ShieldAlert size={18} aria-hidden />
                    <span>{t("cards.allergies", { list: allergies.join(", ") })}</span>
                </div>
            ) : (
                <span className="subtle">{t("cards.allergiesNone")}</span>
            )}

            <dl className="fact-grid">
                <div>
                    <dt>{t("cards.bloodGroup")}</dt>
                    <dd style={{ fontSize: "1.1rem" }}>{patient?.bloodGroup || t("common:state.unknown")}</dd>
                </div>
                <div>
                    <dt>{t("cards.conditions")}</dt>
                    <dd>{conditions.length ? conditions.join(", ") : t("cards.noneRecorded")}</dd>
                </div>
                <div>
                    <dt>{t("cards.patientPhone")}</dt>
                    <dd>{user.phone ? <a href={telLink(user.phone)}>{user.phone}</a> : "—"}</dd>
                </div>
                <div>
                    <dt>{t("cards.emergencyContact")}</dt>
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
    const { t } = useTranslation("hospital");
    const patientCoordinates = emergency.patientLocation?.coordinates;
    const km = distanceKm(hospitalCoordinates, patientCoordinates);

    return (
        <div className="stack-sm">
            <div className="row-between">
                <span className="row" style={{ gap: 6, fontWeight: 600 }}>
                    <MapPin size={16} aria-hidden /> {formatDistance(km, t)}
                </span>
                {patientCoordinates && (
                    <a href={mapsLink(patientCoordinates)} target="_blank" rel="noopener noreferrer">
                        {t("cards.openDirections")}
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

const Reported = ({ description }) => {
    const { t } = useTranslation("hospital");

    return (
        <Trans
            t={t}
            i18nKey="cards.reported"
            values={{ description }}
            components={{ strong: <strong /> }}
        />
    );
};

// ---------- Incoming ----------

export const IncomingCard = ({ emergency, hospitalCoordinates, clockSkewMs, notify }) => {
    const { t } = useTranslation("hospital");
    const queryClient = useQueryClient();
    const [confirmReject, setConfirmReject] = useState(false);
    const name = patientName(emergency, t);

    const respond = useMutation({
        mutationFn: (action) =>
            api(`/emergencies/${emergency._id}/respond`, { method: "PUT", body: { action } }),
        onSuccess: (_, action) => {
            setConfirmReject(false);
            notify(
                action === "ACCEPT" ? "success" : "info",
                action === "ACCEPT"
                    ? t("cards.incoming.acceptedNotice", { name })
                    : t("cards.incoming.declinedNotice", { name })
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
                        ? t("cards.incoming.noLongerOffered", { name })
                        : t("cards.incoming.alreadyAnswered", { name, error: error.message })
                );
                queryClient.invalidateQueries({ queryKey: INBOX_KEY });
            }
        },
    });

    const busy = respond.isPending;
    const inlineError = respond.error && !STALE_STATUSES.includes(respond.error.status) && !confirmReject;

    return (
        <article className="card card-tight sos-card stack" aria-label={t("cards.incoming.ariaLabel", { name })}>
            <div className="row-between" style={{ alignItems: "flex-start" }}>
                <div className="stack-sm">
                    <span className="row" style={{ gap: 6, color: "var(--danger-600)", fontWeight: 800 }}>
                        <Siren size={20} aria-hidden /> {t("cards.incoming.heading")}
                    </span>
                    <Badge tone="danger">{emergencyTypeLabel(emergency.emergencyType || "MEDICAL")}</Badge>
                </div>
                <Elapsed since={emergency.createdAt} label={t("cards.incoming.waiting")} />
            </div>

            <OfferCountdown expiresAt={emergency.offerExpiresAt} skewMs={clockSkewMs} />

            {emergency.description && (
                <p style={{ fontSize: "1.05rem" }}>
                    <Reported description={emergency.description} />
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
                    <Check size={20} aria-hidden /> {t("cards.incoming.accept")}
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
                    <X size={20} aria-hidden /> {t("cards.incoming.reject")}
                </Button>
            </div>

            {confirmReject && (
                <ConfirmDialog
                    title={t("cards.incoming.declineTitle", { name })}
                    confirmLabel={t("cards.incoming.declineConfirm")}
                    pending={busy}
                    error={respond.error}
                    onConfirm={() => respond.mutate("REJECT")}
                    onClose={() => setConfirmReject(false)}
                >
                    <p>
                        <Trans t={t} i18nKey="cards.incoming.declineBody" components={{ strong: <strong /> }} />
                    </p>
                    <p className="muted">{t("cards.incoming.declineFinal")}</p>
                </ConfirmDialog>
            )}
        </article>
    );
};

// ---------- Active ----------

const STEPS = [
    { status: "HOSPITAL_ACCEPTED", labelKey: "cards.steps.accepted", at: "hospitalAcceptedAt" },
    { status: "AMBULANCE_ASSIGNED", labelKey: "cards.steps.ambulanceAssigned", at: "ambulanceAssignedAt" },
    { status: "AMBULANCE_DISPATCHED", labelKey: "cards.steps.dispatched", at: "ambulanceDispatchedAt" },
    { status: "ARRIVING", labelKey: "cards.steps.arriving", at: "arrivingAt" },
    { status: "PATIENT_PICKED_UP", labelKey: "cards.steps.pickedUp", at: "patientPickedUpAt" },
    { status: "HOSPITAL_ARRIVED", labelKey: "cards.steps.atHospital", at: "hospitalArrivedAt" },
    { status: "COMPLETED", labelKey: "cards.steps.completed", at: "completedAt" },
];

// The single next action for each status. `labelKey` is the button,
// `doneKey` the notice shown once it succeeds.
const NEXT_ACTION = {
    HOSPITAL_ACCEPTED: { kind: "assign", labelKey: "cards.next.assign", doneKey: "cards.done.assign" },
    AMBULANCE_ASSIGNED: { kind: "dispatch", labelKey: "cards.next.dispatch", doneKey: "cards.done.dispatch" },
    AMBULANCE_DISPATCHED: { kind: "status", status: "ARRIVING", labelKey: "cards.next.arriving", doneKey: "cards.done.arriving" },
    ARRIVING: { kind: "status", status: "PATIENT_PICKED_UP", labelKey: "cards.next.pickedUp", doneKey: "cards.done.pickedUp" },
    PATIENT_PICKED_UP: { kind: "status", status: "HOSPITAL_ARRIVED", labelKey: "cards.next.arrived", doneKey: "cards.done.arrived" },
    HOSPITAL_ARRIVED: { kind: "status", status: "COMPLETED", labelKey: "cards.next.complete", doneKey: "cards.done.complete", confirm: true },
};

const StepTrail = ({ emergency }) => {
    const { t } = useTranslation("hospital");
    const currentIndex = STEPS.findIndex((s) => s.status === emergency.status);

    return (
        <ol className="steps" aria-label={t("cards.steps.ariaLabel")}>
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
                        {t(step.labelKey)}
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
    const { t } = useTranslation("hospital");
    const ambulances = useAmbulances({ refetchOnMount: "always" });
    const [choice, setChoice] = useState("");
    const close = useStableCallback(() => !pending && onClose());
    const available = (ambulances.data || []).filter((a) => a.status === "AVAILABLE");

    return (
        <Modal
            title={t("cards.assign.title", { name })}
            onClose={close}
            footer={
                <>
                    <Button variant="secondary" onClick={close} disabled={pending}>
                        {t("common:actions.cancel")}
                    </Button>
                    <Button loading={pending} disabled={!choice} onClick={() => onAssign(choice)}>
                        {t("cards.assign.confirm")}
                    </Button>
                </>
            }
        >
            {ambulances.isPending ? (
                <Spinner label={t("cards.assign.loading")} />
            ) : ambulances.isError ? (
                <p role="alert" style={{ color: "var(--danger-600)" }}>
                    {ambulances.error.message}{" "}
                    <Button size="sm" variant="secondary" onClick={() => ambulances.refetch()}>
                        {t("common:actions.retry")}
                    </Button>
                </p>
            ) : available.length === 0 ? (
                <EmptyState
                    icon={Ambulance}
                    title={t("cards.assign.noneTitle")}
                    description={t("cards.assign.noneDescription")}
                    action={<Link to="/hospital/ambulances">{t("cards.assign.manage")}</Link>}
                />
            ) : (
                <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0 }}>
                    <legend className="visually-hidden">{t("cards.assign.legend")}</legend>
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
    const { t } = useTranslation("hospital");
    const queryClient = useQueryClient();
    const [dialog, setDialog] = useState(null); // "assign" | "confirm"
    const name = patientName(emergency, t);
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
            notify("success", t(variables.doneKey, { name }));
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
        <article className="card card-tight active-card stack" aria-label={t("cards.active.ariaLabel", { name })}>
            <div className="row-between" style={{ alignItems: "flex-start" }}>
                <div className="stack-sm">
                    <StatusBadge status={emergency.status} />
                    <strong style={{ fontSize: "1.1rem" }}>{name}</strong>
                    <span className="muted">{emergencyTypeLabel(emergency.emergencyType || "MEDICAL")}</span>
                </div>
                <Elapsed since={emergency.createdAt} label={t("cards.active.sinceSos")} />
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
                        {t(next.labelKey)}
                    </Button>
                    {missingAmbulance && (
                        <span className="subtle">{t("cards.active.missingAmbulance")}</span>
                    )}
                    {step.error && !dialog && (
                        <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                            {t("cards.active.updateFailed", { error: step.error.message })}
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
                                <Phone size={14} aria-hidden /> {ambulance.driverName || t("cards.active.driver")}
                            </a>
                        )}
                    </div>
                    {ambulance.status === "ON_TRIP" && <GpsShare ambulance={ambulance} />}
                </div>
            )}

            <details>
                <summary style={{ cursor: "pointer", fontWeight: 600 }}>{t("cards.active.details")}</summary>
                <div className="stack" style={{ marginTop: "var(--space-3)" }}>
                    {emergency.description && (
                        <p>
                            <Reported description={emergency.description} />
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
                    title={t("cards.complete.title", { name })}
                    tone="primary"
                    confirmLabel={t("cards.complete.confirm")}
                    pending={step.isPending}
                    error={step.error}
                    onConfirm={() => step.mutate(next)}
                    onClose={() => setDialog(null)}
                >
                    <p>
                        <Trans
                            t={t}
                            i18nKey="cards.complete.body"
                            values={{ vehicle: ambulance?.vehicleNumber || "—" }}
                            components={{ strong: <strong className="mono" /> }}
                        />
                    </p>
                </ConfirmDialog>
            )}
        </article>
    );
};
