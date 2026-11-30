import { useEffect, useRef, useState } from "react";

import { api } from "../../lib/api";

const SEND_EVERY_MS = 10000;

export const hasGeolocation = typeof navigator !== "undefined" && "geolocation" in navigator;

// Translation keys for geolocation error codes, rendered by the caller.
const GEO_ERROR_KEYS = {
    1: "driver:gps.errors.denied",
    2: "driver:gps.errors.unavailable",
    3: "driver:gps.errors.timeout",
};

// Shares the phone's GPS as the ambulance position while `active`, posting
// the latest fix at most every ~10 s. The caller remounts the component that
// uses this hook (via `key`) to restart it, e.g. after permission is fixed.
//
// phase: "off" | "waiting" (no fix sent yet) | "sharing" | "denied" | "error"
// errorKey: a translation key for a known GPS problem; error: a server or
// browser message shown as returned (when there's no key).
export const useGpsSharing = ({ active, onSent }) => {
    const [state, setState] = useState(() => ({
        phase: active && hasGeolocation ? "waiting" : "off",
        lastSentAt: null,
        accuracy: null,
        error: null,
        errorKey: null,
    }));
    const onSentRef = useRef(onSent);

    useEffect(() => {
        onSentRef.current = onSent;
    });

    useEffect(() => {
        if (!active || !hasGeolocation) return undefined;

        let latest = null;
        let lastSentAt = 0;
        let inFlight = false;
        let stopped = false;

        const send = async () => {
            if (!latest || inFlight || stopped || Date.now() - lastSentAt < SEND_EVERY_MS - 1000) return;

            inFlight = true;
            try {
                const result = await api("/driver/location", { method: "PUT", body: { coordinates: latest } });
                lastSentAt = Date.now();
                if (stopped) return;
                setState((s) => ({ ...s, phase: "sharing", lastSentAt: new Date(lastSentAt), error: null, errorKey: null }));
                onSentRef.current?.(result, latest);
            } catch (error) {
                if (stopped) return;
                // 400 means the ambulance is no longer on a trip: the job
                // refresh turns sharing off. Anything else retries next tick.
                setState((s) => ({ ...s, phase: "error", error: error.message, errorKey: null }));
            } finally {
                inFlight = false;
            }
        };

        const watchId = navigator.geolocation.watchPosition(
            (position) => {
                latest = [position.coords.longitude, position.coords.latitude];
                setState((s) => ({ ...s, accuracy: Math.round(position.coords.accuracy) }));
                send();
            },
            (error) => {
                if (stopped) return;
                const errorKey = GEO_ERROR_KEYS[error.code] || null;
                setState((s) => ({
                    ...s,
                    phase: error.code === 1 ? "denied" : s.phase === "sharing" ? "sharing" : "error",
                    error: errorKey ? null : error.message,
                    errorKey,
                }));
            },
            { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
        );
        const timer = setInterval(send, SEND_EVERY_MS);

        return () => {
            stopped = true;
            navigator.geolocation.clearWatch(watchId);
            clearInterval(timer);
        };
    }, [active]);

    return state;
};
