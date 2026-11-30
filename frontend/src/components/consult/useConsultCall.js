import { useCallback, useEffect, useRef, useState } from "react";

import socket from "../../socket";
import { api } from "../../lib/api";
import { CallSession } from "./callSession";

const stopTracks = (stream) => stream?.getTracks().forEach((track) => track.stop());

// Asks for the camera and microphone. Falls back to audio only when there
// is no camera. `retry` asks again (after the user fixes permissions).
export const useLocalMedia = (enabled = true) => {
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState({ stream: null, error: null, attempt: -1 });

    useEffect(() => {
        if (!enabled) return undefined;

        let cancelled = false;
        let acquired = null;
        const media = navigator.mediaDevices;

        const finish = (stream, error) => {
            if (cancelled) {
                stopTracks(stream);
                return;
            }
            acquired = stream;
            setResult({ stream, error, attempt });
        };

        if (!media?.getUserMedia) {
            Promise.resolve().then(() =>
                // Shown via mediaErrorKey() as consult:media.notSupported.
                finish(null, { name: "NotSupportedError" })
            );
        } else {
            media
                .getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true })
                .catch((error) =>
                    error?.name === "NotFoundError" || error?.name === "OverconstrainedError"
                        ? media.getUserMedia({ audio: true })
                        : Promise.reject(error)
                )
                .then((stream) => finish(stream, null))
                .catch((error) => finish(null, error));
        }

        return () => {
            cancelled = true;
            stopTracks(acquired);
        };
    }, [enabled, attempt]);

    const pending = enabled && result.attempt !== attempt;

    return {
        stream: pending ? null : result.stream,
        error: pending ? null : result.error,
        pending,
        retry: useCallback(() => setAttempt((value) => value + 1), []),
    };
};

const INITIAL = {
    status: "idle",
    peerPresent: false,
    remoteStream: null,
    relay: null,
    message: null,
    messageKey: null,
    code: null,
};

// Runs a CallSession while `active`. Leaving the page hangs up.
export const useCallSession = ({ appointmentId, role, stream, active }) => {
    const [state, setState] = useState(INITIAL);
    const sessionRef = useRef(null);

    useEffect(() => {
        if (!active || !role) return undefined;

        const session = new CallSession({
            socket,
            appointmentId,
            role,
            stream,
            getIceServers: () => api(`/consultations/${appointmentId}/ice-servers`),
            onChange: setState,
        });

        sessionRef.current = session;
        session.start();

        return () => {
            session.leave();
            sessionRef.current = null;
        };
    }, [active, appointmentId, role, stream]);

    const hangUp = useCallback(() => sessionRef.current?.leave("left"), []);
    const retry = useCallback(() => sessionRef.current?.retry(), []);

    return { ...state, hangUp, retry };
};
