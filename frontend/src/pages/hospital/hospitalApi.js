// Queries, helpers and hooks shared by the hospital area.
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { formatNumber } from "../../lib/format";

export const PROFILE_KEY = ["hospital", "profile"];
export const INBOX_KEY = ["hospital", "inbox"];
export const AMBULANCES_KEY = ["hospital", "ambulances"];

// 404 means "no profile yet" — a normal state, not something to retry.
export const useHospitalProfile = () =>
    useQuery({
        queryKey: PROFILE_KEY,
        queryFn: () => api("/hospitals/profile"),
        retry: (count, error) => count < 2 && !(error?.status >= 400 && error?.status < 500),
    });

export const useAmbulances = (options = {}) =>
    useQuery({
        queryKey: AMBULANCES_KEY,
        queryFn: () => api("/ambulances/my"),
        ...options,
    });

// A profile location of [0, 0] is the schema default, not a real place.
export const realCoordinates = (coordinates) =>
    Array.isArray(coordinates) &&
    coordinates.length === 2 &&
    coordinates.every((n) => typeof n === "number") &&
    !(coordinates[0] === 0 && coordinates[1] === 0)
        ? coordinates
        : null;

// Great-circle distance in km between two [lng, lat] points.
export const distanceKm = (from, to) => {
    if (!realCoordinates(from) || !realCoordinates(to)) return null;

    const rad = (deg) => (deg * Math.PI) / 180;
    const [lng1, lat1] = from;
    const [lng2, lat2] = to;
    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;

    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

// Distance text; `t` is the caller's t() from useTranslation().
export const formatDistance = (km, t) => {
    if (km === null || km === undefined) return t("hospital:distance.unknown");
    return km < 1
        ? t("hospital:distance.metres", { distance: formatNumber(Math.round(km * 1000)) })
        : t("hospital:distance.km", {
              distance: formatNumber(km, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
          });
};

// "4:07" / "1:02:30" since `from`.
export const formatElapsed = (from, now) => {
    const start = new Date(from).getTime();
    if (Number.isNaN(start)) return "—";

    const total = Math.max(0, Math.floor((now - start) / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, "0");

    return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};

// A function identity that never changes but always calls the latest
// `fn`. The shared Modal re-focuses itself whenever its onClose prop
// changes, so dialogs must receive a stable one.
export const useStableCallback = (fn) => {
    const ref = useRef(fn);

    useEffect(() => {
        ref.current = fn;
    });

    return useCallback((...args) => ref.current?.(...args), []);
};

// Current time, re-rendering every `intervalMs`.
export const useNow = (intervalMs = 1000) => {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), intervalMs);
        return () => clearInterval(id);
    }, [intervalMs]);

    return now;
};

export const mapsLink = ([lng, lat]) =>
    `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

export const telLink = (phone) => `tel:${String(phone).replace(/[^\d+]/g, "")}`;

// Reads the browser's position once. Resolves to [lng, lat]. Error
// messages come from `t`, the caller's t() from useTranslation().
export const getDevicePosition = (t) =>
    new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error(t("hospital:geo.unsupported")));
            return;
        }

        navigator.geolocation.getCurrentPosition(
            (position) => resolve([position.coords.longitude, position.coords.latitude]),
            (error) => reject(new Error(geoErrorMessage(error, t))),
            { enableHighAccuracy: true, timeout: 15000 }
        );
    });

const GEO_ERROR_KEYS = {
    1: "hospital:geo.denied",
    2: "hospital:geo.unavailable",
    3: "hospital:geo.timeout",
};

export const geoErrorMessage = (error, t) =>
    GEO_ERROR_KEYS[error?.code] ? t(GEO_ERROR_KEYS[error.code]) : error?.message || t("hospital:geo.failed");
