import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";

import { formatTime } from "../../../lib/format";

const TIMELINE_STEPS = [
    { status: "REQUESTED", labelKey: "timeline.steps.REQUESTED", timestamp: "createdAt" },
    { status: "HOSPITAL_ACCEPTED", labelKey: "timeline.steps.HOSPITAL_ACCEPTED", timestamp: "hospitalAcceptedAt" },
    { status: "AMBULANCE_ASSIGNED", labelKey: "timeline.steps.AMBULANCE_ASSIGNED", timestamp: "ambulanceAssignedAt" },
    { status: "AMBULANCE_DISPATCHED", labelKey: "timeline.steps.AMBULANCE_DISPATCHED", timestamp: "ambulanceDispatchedAt" },
    { status: "ARRIVING", labelKey: "timeline.steps.ARRIVING", timestamp: "arrivingAt" },
    { status: "PATIENT_PICKED_UP", labelKey: "timeline.steps.PATIENT_PICKED_UP", timestamp: "patientPickedUpAt" },
    { status: "HOSPITAL_ARRIVED", labelKey: "timeline.steps.HOSPITAL_ARRIVED", timestamp: "hospitalArrivedAt" },
    { status: "COMPLETED", labelKey: "timeline.steps.COMPLETED", timestamp: "completedAt" },
];

const EmergencyTimeline = ({ emergency }) => {
    const { t } = useTranslation("emergency");

    if (!emergency) return null;

    const currentIndex = TIMELINE_STEPS.findIndex((step) => step.status === emergency.status);

    return (
        <ol aria-label={t("timeline.label")} style={{ listStyle: "none", margin: 0, padding: 0 }}>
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
                                {t(step.labelKey)}
                            </strong>
                            <span className="subtle">
                                {timestamp ? formatTime(timestamp) : current ? t("timeline.inProgress") : t("timeline.pending")}
                                {done && <span className="visually-hidden"> {t("timeline.doneHidden")}</span>}
                            </span>
                        </span>
                    </li>
                );
            })}
        </ol>
    );
};

export default EmergencyTimeline;
