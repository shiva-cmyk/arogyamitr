import { Check } from "lucide-react";

import { formatTime } from "../../../lib/format";

const TIMELINE_STEPS = [
    { status: "REQUESTED", label: "SOS sent", timestamp: "createdAt" },
    { status: "HOSPITAL_ACCEPTED", label: "Hospital accepted", timestamp: "hospitalAcceptedAt" },
    { status: "AMBULANCE_ASSIGNED", label: "Ambulance assigned", timestamp: "ambulanceAssignedAt" },
    { status: "AMBULANCE_DISPATCHED", label: "Ambulance on the way", timestamp: "ambulanceDispatchedAt" },
    { status: "ARRIVING", label: "Ambulance arriving", timestamp: "arrivingAt" },
    { status: "PATIENT_PICKED_UP", label: "Picked up", timestamp: "patientPickedUpAt" },
    { status: "HOSPITAL_ARRIVED", label: "Reached hospital", timestamp: "hospitalArrivedAt" },
    { status: "COMPLETED", label: "Completed", timestamp: "completedAt" },
];

const EmergencyTimeline = ({ emergency }) => {
    if (!emergency) return null;

    const currentIndex = TIMELINE_STEPS.findIndex((step) => step.status === emergency.status);

    return (
        <ol aria-label="Emergency progress" style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {TIMELINE_STEPS.map((step, index) => {
                const timestamp = emergency[step.timestamp];
                const done = Boolean(timestamp) || index < currentIndex;
                const current = index === currentIndex;
                const last = index === TIMELINE_STEPS.length - 1;

                return (
                    <li
                        key={step.status}
                        aria-current={current ? "step" : undefined}
                        style={{ display: "flex", gap: "var(--space-3)", position: "relative", paddingBottom: last ? 0 : "var(--space-4)" }}
                    >
                        {!last && (
                            <span
                                aria-hidden
                                style={{
                                    position: "absolute",
                                    left: 13,
                                    top: 28,
                                    bottom: 0,
                                    width: 2,
                                    background: done ? "var(--success-600)" : "var(--border)",
                                }}
                            />
                        )}
                        <span
                            aria-hidden
                            style={{
                                width: 28,
                                height: 28,
                                borderRadius: "50%",
                                flexShrink: 0,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                background: done ? "var(--success-600)" : "var(--surface-muted)",
                                color: done ? "var(--surface)" : "var(--text-subtle)",
                                border: current && !done ? "2px solid var(--brand-600)" : "none",
                            }}
                        >
                            {done ? <Check size={16} /> : "•"}
                        </span>
                        <span className="stack-sm" style={{ gap: 0 }}>
                            <strong style={{ color: done || current ? "var(--text)" : "var(--text-subtle)" }}>
                                {step.label}
                            </strong>
                            <span className="subtle">
                                {timestamp ? formatTime(timestamp) : current ? "In progress" : "Pending"}
                                <span className="visually-hidden">{done ? " (done)" : ""}</span>
                            </span>
                        </span>
                    </li>
                );
            })}
        </ol>
    );
};

export default EmergencyTimeline;
