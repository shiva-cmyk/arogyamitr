import { useCallback, useEffect, useRef, useState } from "react";

// Minimal data hook: { data, error, loading, refreshing, refresh, setData }.
// Keeps showing the last data while refreshing or after an error.
export const useApiData = (fetcher, { enabled = true, intervalMs } = {}) => {
    const [state, setState] = useState({ data: undefined, error: null, loading: enabled, refreshing: false });
    const fetcherRef = useRef(fetcher);
    fetcherRef.current = fetcher;
    const mounted = useRef(true);

    useEffect(
        () => () => {
            mounted.current = false;
        },
        []
    );

    const load = useCallback(async (mode = "refresh") => {
        setState((s) => ({ ...s, refreshing: mode === "refresh", loading: mode === "initial" && s.data === undefined }));
        try {
            const data = await fetcherRef.current();
            if (mounted.current) setState({ data, error: null, loading: false, refreshing: false });
            return data;
        } catch (error) {
            if (mounted.current) setState((s) => ({ ...s, error, loading: false, refreshing: false }));
            return undefined;
        }
    }, []);

    useEffect(() => {
        if (!enabled) return undefined;
        load("initial");
        if (!intervalMs) return undefined;
        const timer = setInterval(() => load("background"), intervalMs);
        return () => clearInterval(timer);
    }, [enabled, intervalMs, load]);

    const setData = useCallback(
        (updater) => setState((s) => ({ ...s, data: typeof updater === "function" ? updater(s.data) : updater })),
        []
    );

    return { ...state, refresh: () => load("refresh"), reload: () => load("background"), setData };
};
