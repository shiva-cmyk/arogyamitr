import { useEffect, useRef, useState } from "react";

import { api } from "../../lib/api";

const SEND_EVERY_MS = 10000;

export const hasGeolocation = typeof navigator !== "undefined" && "geolocation" in navigator;

const GEO_ERRORS = {
    1: "Location permission is blocked. Allow location for this site in your browser settings, then tap Try again.",
    2: "This phone can't find its location right now. Move to open sky if you can.",
    3: "Getting a GPS fix is taking too long. Still trying…",
};

// Shares the phone's GPS as the ambulance position while `active`, posting
// the latest fix at most every ~10 s. The caller remounts the component that
// uses this hook (via `key`) to restart it, e.g. after permission is fixed.
//
// phase: "off" | "waiting" (no fix sent yet) | "sharing" | "denied" | "error"
export const useGpsSharing = ({ active, onSent }) => {
    const [state, setState] = useState(() => ({
        phase: active && hasGeolocation ? "waiting" : "off",
        lastSentAt: null,
        accuracy: null,
        error: null,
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
                setState((s) => ({ ...s, phase: "sharing", lastSentAt: new Date(lastSentAt), error: null }));
                onSentRef.current?.(result, latest);
            } catch (error) {
                if (stopped) return;
                // 400 means the ambulance is no longer on a trip: the job
                // refresh turns sharing off. Anything else retries next tick.
                setState((s) => ({ ...s, phase: "error", error: error.message }));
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
                setState((s) => ({
                    ...s,
                    phase: error.code === 1 ? "denied" : s.phase === "sharing" ? "sharing" : "error",
                    error: GEO_ERRORS[error.code] || error.message,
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
