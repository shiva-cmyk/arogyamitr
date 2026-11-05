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

// Friendly text for camera / microphone errors from getUserMedia.
export const mediaErrorMessage = (error) => {
    switch (error?.name) {
        case "NotAllowedError":
        case "SecurityError":
            return "Camera and microphone access is blocked. Allow access in your browser's site settings (the camera icon in the address bar), then try again.";
        case "NotFoundError":
        case "OverconstrainedError":
            return "No camera or microphone was found. Connect one and try again.";
        case "NotReadableError":
        case "AbortError":
            return "Your camera or microphone is being used by another app. Close it and try again.";
        default:
            return "We couldn't start your camera and microphone. Try again, or use a different browser.";
    }
};

export const STATUS_TEXT = {
    idle: "Not connected",
    joining: "Joining the consultation…",
    waiting: "Waiting for the other person to join",
    connecting: "Connecting video…",
    connected: "Connected",
    reconnecting: "Connection interrupted. Reconnecting…",
    failed: "Connection failed",
    ended: "The consultation has been completed",
    replaced: "You joined this call from another tab or device",
    left: "You left the call",
    error: "Couldn't join the consultation",
};
