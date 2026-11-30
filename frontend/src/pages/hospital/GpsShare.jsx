import { useEffect, useState } from "react";
import { LocateFixed, LocateOff } from "lucide-react";

import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDateParts, formatNumber } from "../../lib/format";
import { Button } from "../../components/ui";
import { geoErrorMessage } from "./hospitalApi";

const SEND_EVERY_MS = 10000;
const hasGeolocation = typeof navigator !== "undefined" && "geolocation" in navigator;

// Fallback for crews without the driver app (/driver): staff can ride along
// with a phone and share its GPS as the ambulance's position. Sends the latest fix every ~10s while
// the ambulance is ON_TRIP; stops on unmount or when the server refuses.
export const GpsShare = ({ ambulance }) => {
    const { t } = useTranslation("hospital");
    const [sharing, setSharing] = useState(false);
    const [state, setState] = useState({ lastSent: null, accuracy: null, error: null });

    useEffect(() => {
        if (!sharing) return undefined;

        let latest = null;
        let lastSentAt = 0;
        let inFlight = false;
        let stopped = false;

        const send = async () => {
            if (!latest || inFlight || stopped || Date.now() - lastSentAt < SEND_EVERY_MS - 1000) return;

            inFlight = true;
            try {
                await api(`/ambulances/${ambulance._id}/location`, {
                    method: "PUT",
                    body: { coordinates: latest },
                });
                lastSentAt = Date.now();
                if (!stopped) setState((s) => ({ ...s, lastSent: new Date(lastSentAt), error: null }));
            } catch (error) {
                if (stopped) return;
                setState((s) => ({ ...s, error: error.message }));
                // 400/404: the ambulance is no longer on a trip — stop.
                if (error.status === 400 || error.status === 404) setSharing(false);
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
                // Kept as { code, message } and translated at render time.
                setState((s) => ({ ...s, error: { code: error.code, message: error.message } }));
                if (error.code === 1) setSharing(false);
            },
            { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
        );
        const timer = setInterval(send, SEND_EVERY_MS);

        return () => {
            stopped = true;
            navigator.geolocation.clearWatch(watchId);
            clearInterval(timer);
        };
    }, [sharing, ambulance._id]);

    if (!hasGeolocation) {
        return <p className="subtle">{t("gps.unsupported")}</p>;
    }

    const sentText = () => {
        const time = formatDateParts(state.lastSent, { hour: "numeric", minute: "2-digit", second: "2-digit" });
        return state.accuracy
            ? t("gps.sharingAccuracy", { time, accuracy: formatNumber(state.accuracy) })
            : t("gps.sharing", { time });
    };

    return (
        <div className="stack-sm" aria-live="polite">
            <Button
                variant={sharing ? "danger" : "secondary"}
                onClick={() => {
                    setState({ lastSent: null, accuracy: null, error: null });
                    setSharing((on) => !on);
                }}
                aria-pressed={sharing}
            >
                {sharing ? <LocateOff size={18} aria-hidden /> : <LocateFixed size={18} aria-hidden />}
                {sharing ? t("gps.stop") : t("gps.start")}
            </Button>
            {sharing && <span className="subtle">{state.lastSent ? sentText() : t("gps.waiting")}</span>}
            {state.error && (
                <span role="alert" style={{ color: "var(--danger-600)", fontSize: "0.9rem" }}>
                    {typeof state.error === "string" ? state.error : geoErrorMessage(state.error, t)}
                </span>
            )}
        </div>
    );
};
