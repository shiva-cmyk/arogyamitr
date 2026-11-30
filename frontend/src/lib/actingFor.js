import { useSyncExternalStore } from "react";

import { getSessionTag } from "../auth";

// Which dependant (a family member without their own login) the signed-in
// patient is currently acting for. Kept in this browser only and tied to
// the current sign-in session (not the access token, which rotates every
// few minutes), so signing out or another person signing in on the same
// device always starts as themselves.
const KEY = "arogya_mitra_acting_for";
const listeners = new Set();

const read = () => {
    try {
        const tag = getSessionTag();
        const stored = JSON.parse(localStorage.getItem(KEY) || "null");
        return tag && stored && stored.tag === tag ? stored : null;
    } catch {
        return null;
    }
};

let snapshot = read();

const emit = () => {
    snapshot = read();
    listeners.forEach((listener) => listener());
};

// { patientId, name } or null.
export const getActingFor = () => {
    const current = read();
    return current ? { patientId: current.patientId, name: current.name } : null;
};

// Header value for API calls, or null when acting for yourself.
export const actingForHeader = () => read()?.patientId || null;

export const setActingFor = (dependant) => {
    try {
        if (dependant) {
            localStorage.setItem(
                KEY,
                JSON.stringify({ patientId: dependant._id, name: dependant.name, tag: getSessionTag() })
            );
        } else {
            localStorage.removeItem(KEY);
        }
    } catch {
        // Storage unavailable: acting-for simply stays off.
    }
    emit();
};

const subscribe = (listener) => {
    listeners.add(listener);
    const onStorage = (event) => event.key === KEY && emit();
    window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
};

const getSnapshot = () => {
    const current = read();
    if (current?.patientId !== snapshot?.patientId || current?.name !== snapshot?.name) {
        snapshot = current;
    }
    return snapshot;
};

// React hook: { patientId, name } | null, re-rendering on switch.
export const useActingFor = () => useSyncExternalStore(subscribe, getSnapshot);
