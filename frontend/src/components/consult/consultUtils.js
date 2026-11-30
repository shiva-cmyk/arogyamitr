// Shared helpers for video consultations and appointment messages. No
// components here, so fast refresh keeps working for the component files.
import { useEffect, useState } from "react";

// Mirrors backend consultation.access.js: the room opens 15 minutes
// before the slot and closes 60 minutes after the slot ends.
const OPENS_BEFORE_MS = 15 * 60000;
const CLOSES_AFTER_MS = 60 * 60000;

export const consultWindowOf = (appointment) => {
    const start = new Date(appointment.appointmentDate).getTime();
    const end = start + (appointment.durationMinutes || 15) * 60000;

    return {
        opensAt: new Date(start - OPENS_BEFORE_MS),
        closesAt: new Date(end + CLOSES_AFTER_MS),
    };
};

export const isVideo = (appointment) => appointment?.mode === "VIDEO";

// "open" | "early" | "closed" | null (not a confirmed video appointment).
export const videoCallState = (appointment, now = Date.now()) => {
    if (!isVideo(appointment) || appointment.status !== "CONFIRMED") return null;

    const { opensAt, closesAt } = consultWindowOf(appointment);
    if (now < opensAt.getTime()) return "early";
    if (now > closesAt.getTime()) return "closed";
    return "open";
};

// Re-renders every `intervalMs` so time-based UI (join buttons) updates.
export const useNow = (intervalMs = 30000) => {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), intervalMs);
        return () => clearInterval(timer);
    }, [intervalMs]);

    return now;
};

export const MESSAGE_MAX_LENGTH = 2000;

export const messagesKey = (appointmentId) => ["appointment-messages", appointmentId];

// Translation key for a camera / microphone error from getUserMedia.
export const mediaErrorKey = (error) => {
    switch (error?.name) {
        case "NotAllowedError":
        case "SecurityError":
            return "consult:media.blocked";
        case "NotFoundError":
        case "OverconstrainedError":
            return "consult:media.notFound";
        case "NotReadableError":
        case "AbortError":
            return "consult:media.inUse";
        case "NotSupportedError":
            return "consult:media.notSupported";
        default:
            return "consult:media.generic";
    }
};

// Translation keys for each call status.
export const STATUS_KEYS = {
    idle: "consult:status.idle",
    joining: "consult:status.joining",
    waiting: "consult:status.waiting",
    connecting: "consult:status.connecting",
    connected: "consult:status.connected",
    reconnecting: "consult:status.reconnecting",
    failed: "consult:status.failed",
    ended: "consult:status.ended",
    replaced: "consult:status.replaced",
    left: "consult:status.left",
    error: "consult:status.error",
};
