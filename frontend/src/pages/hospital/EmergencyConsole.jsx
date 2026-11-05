import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, BellRing, RefreshCw, Siren, Volume2, VolumeX, Wifi, WifiOff, X } from "lucide-react";

import "./hospital.css";
import { api } from "../../lib/api";
import { useSocketEvent } from "../../lib/useSocketEvent";
import socket from "../../socket";
import { Alert, Badge, Button, EmptyState, ErrorState, PageHeader, Spinner } from "../../components/ui";
import { ActiveCard, IncomingCard } from "./EmergencyCards";
import { CapacityPanel } from "./CapacityPanel";
import { INBOX_KEY, realCoordinates, useHospitalProfile } from "./hospitalApi";

const POLL_MS = 15000;
const REPEAT_ALARM_MS = 30000;

let noticeSeq = 0;

// Short three-tone alarm via WebAudio. Browsers only allow audio after a
// user gesture, so the context is created when staff turn sound on.
const useAlarm = () => {
    const contextRef = useRef(null);
    const [enabled, setEnabled] = useState(false);

    const beep = useCallback(() => {
        const context = contextRef.current;
        if (!context) return;

        [0, 0.25, 0.5].forEach((offset) => {
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            const start = context.currentTime + offset;

            oscillator.type = "square";
            oscillator.frequency.value = 880;
            gain.gain.setValueAtTime(0.15, start);
            gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
            oscillator.connect(gain).connect(context.destination);
            oscillator.start(start);
            oscillator.stop(start + 0.2);
        });
    }, []);

    const toggle = useCallback(() => {
        if (enabled) {
            setEnabled(false);
            return;
        }

        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;

        contextRef.current = contextRef.current || new AudioContext();
        contextRef.current.resume();
        setEnabled(true);
        beep();
    }, [enabled, beep]);

    return { enabled, toggle, beep, supported: Boolean(window.AudioContext || window.webkitAudioContext) };
};

// Flashes the tab title while SOS requests wait, so a backgrounded tab
// still draws attention.
const useTitleFlash = (count) => {
    useEffect(() => {
        if (!count) return undefined;

        const original = document.title;
        let on = false;
        const id = setInterval(() => {
            on = !on;
            document.title = on ? `(${count}) SOS WAITING` : original;
        }, 1000);

        return () => {
            clearInterval(id);
            document.title = original;
        };
    }, [count]);
};

const StatusBanners = ({ profile, inboxError }) => {
    if (profile.isPending) return null;

    if (profile.error?.status === 404 || inboxError?.status === 404) {
        return (
            <Alert tone="danger" icon={Siren} title="Set up your hospital profile">
                Your hospital can&apos;t receive SOS requests until its profile exists and is verified.{" "}
                <Link to="/hospital/profile">Create profile</Link>
            </Alert>
        );
    }

    const hospital = profile.data;
    if (!hospital) return null;

    return (
        <>
            {!hospital.isVerified && (
                <Alert tone="danger" icon={Siren} title="Not receiving emergencies: hospital not verified">
                    Status: <strong>{hospital.verificationStatus || "PENDING"}</strong>.{" "}
                    {hospital.verificationNote && <>Note: {hospital.verificationNote}. </>}
                    Patients&apos; SOS requests only go to verified hospitals. An Arogya Mitra admin reviews your
                    registration. <Link to="/hospital/profile">View profile</Link>
                </Alert>
            )}
            {!hospital.emergencyAvailable && (
                <Alert tone="warning" icon={Siren} title="Emergency service is switched off">
                    Your hospital is not offered to patients raising an SOS.{" "}
                    <Link to="/hospital/profile">Turn it on in your profile</Link>
                </Alert>
            )}
            {hospital.emergencyAvailable && !realCoordinates(hospital.location?.coordinates) && (
                <Alert tone="warning" icon={Siren} title="Hospital location missing">
                    SOS routing finds hospitals by location. <Link to="/hospital/profile">Add your location</Link>
                </Alert>
            )}
        </>
    );
};

const Notices = ({ notices, onDismiss }) => (
    <div className="stack-sm" aria-live="polite">
        {notices.map((notice) => (
            <div key={notice.id} className={`alert alert-${notice.tone}`} style={{ alignItems: "center" }}>
                <span style={{ flex: 1, fontWeight: 600 }}>{notice.text}</span>
                <Button variant="ghost" size="sm" aria-label="Dismiss" onClick={() => onDismiss(notice.id)}>
                    <X size={16} />
                </Button>
            </div>
        ))}
    </div>
);

export const EmergencyConsole = () => {
    const queryClient = useQueryClient();
    const profile = useHospitalProfile();
    const alarm = useAlarm();
    const [connected, setConnected] = useState(() => socket.connected);
    const [notices, setNotices] = useState([]);

    const inbox = useQuery({
        queryKey: INBOX_KEY,
        queryFn: () => api("/emergencies/hospital/inbox"),
        refetchInterval: POLL_MS,
        refetchIntervalInBackground: true,
        staleTime: 0,
    });

    const incoming = inbox.data?.incoming || [];
    const active = inbox.data?.active || [];
    const hospitalCoordinates = realCoordinates(profile.data?.location?.coordinates);
    // Server minus browser clock, so offer countdowns match the server.
    const clockSkewMs = inbox.data?.serverTime
        ? new Date(inbox.data.serverTime).getTime() - inbox.dataUpdatedAt
        : 0;

    const notify = useCallback((tone, text) => {
        noticeSeq += 1;
        const id = noticeSeq;
        setNotices((list) => [{ id, tone, text }, ...list].slice(0, 5));
    }, []);

    const dismiss = useCallback((id) => setNotices((list) => list.filter((n) => n.id !== id)), []);

    const refresh = useCallback(
        () => queryClient.invalidateQueries({ queryKey: INBOX_KEY }),
        [queryClient]
    );

    const nameFor = (emergencyId) => {
        const all = [...incoming, ...active];
        const found = all.find((e) => String(e._id) === String(emergencyId));
        return found?.patientId?.userId?.name;
    };

    useSocketEvent("emergency:incoming", () => {
        refresh();
        if (alarm.enabled) alarm.beep();
    });

    useSocketEvent("emergency:status", (payload) => {
        refresh();
        if (payload?.status === "CANCELLED") {
            const name = nameFor(payload.emergencyId);
            notify(
                "warning",
                `${name ? `${name}'s` : "An"} emergency was cancelled by the patient${
                    payload.cancellationReason ? `: ${payload.cancellationReason}` : "."
                }`
            );
        }
    });

    useSocketEvent("emergency:withdrawn", (payload) => {
        const name = nameFor(payload?.emergencyId);
        refresh();
        notify(
            "info",
            `${name ? `SOS from ${name}` : "An SOS"} was withdrawn from your hospital${
                payload?.reason ? `: ${payload.reason}` : "."
            }`
        );
    });

    // Live ambulance position and ETA for accepted emergencies.
    useSocketEvent("ambulance:location", (payload) => {
        queryClient.setQueryData(INBOX_KEY, (data) => {
            if (!data?.active) return data;

            return {
                ...data,
                active: data.active.map((emergency) => {
                    const ambulance = emergency.ambulanceId;
                    if (String(emergency._id) !== String(payload?.emergencyId) || !ambulance || typeof ambulance !== "object") {
                        return emergency;
                    }

                    return {
                        ...emergency,
                        etaMinutes: payload.etaMinutes ?? null,
                        etaTarget: payload.etaTarget ?? null,
                        ambulanceId: {
                            ...ambulance,
                            currentLocation: { type: "Point", coordinates: payload.coordinates },
                            updatedAt: payload.updatedAt,
                        },
                    };
                }),
            };
        });
    });

    useSocketEvent("connect", () => {
        setConnected(true);
        refresh();
    });
    useSocketEvent("disconnect", () => setConnected(false));

    useTitleFlash(incoming.length);

    // Keep sounding while requests wait unanswered.
    useEffect(() => {
        if (!incoming.length || !alarm.enabled) return undefined;
        const id = setInterval(alarm.beep, REPEAT_ALARM_MS);
        return () => clearInterval(id);
    }, [incoming.length, alarm.enabled, alarm.beep]);

    const inboxMissingProfile = inbox.error?.status === 404;

    return (
        <div className="stack hospital-page">
            <PageHeader
                title="Emergency console"
                description="Answer SOS requests and move each accepted emergency through to completion."
                actions={
                    <>
                        {connected ? (
                            <Badge tone="success"><Wifi size={14} aria-hidden /> Live</Badge>
                        ) : (
                            <Badge tone="warning"><WifiOff size={14} aria-hidden /> Reconnecting · polling</Badge>
                        )}
                        {alarm.supported && (
                            <Button variant="secondary" size="sm" onClick={alarm.toggle} aria-pressed={alarm.enabled}>
                                {alarm.enabled ? <Volume2 size={16} aria-hidden /> : <VolumeX size={16} aria-hidden />}
                                {alarm.enabled ? "Sound on" : "Turn sound on"}
                            </Button>
                        )}
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => inbox.refetch()}
                            aria-label="Refresh inbox"
                        >
                            <RefreshCw size={16} aria-hidden /> Refresh
                        </Button>
                    </>
                }
            />

            <StatusBanners profile={profile} inboxError={inbox.error} />

            {profile.data && <CapacityPanel hospital={profile.data} />}

            <div aria-live="assertive" aria-atomic="true">
                {incoming.length > 0 && (
                    <div className="sos-banner">
                        <BellRing size={28} aria-hidden />
                        <span>
                            {incoming.length === 1
                                ? "1 SOS is waiting for your answer"
                                : `${incoming.length} SOS requests are waiting for your answer`}
                        </span>
                    </div>
                )}
            </div>

            <Notices notices={notices} onDismiss={dismiss} />

            {inbox.isError && inbox.data && (
                <Alert tone="warning" title="Couldn't refresh">
                    Showing the last update from {new Date(inbox.dataUpdatedAt).toLocaleTimeString("en-IN")}.
                    Retrying automatically. ({inbox.error.message})
                </Alert>
            )}

            {inbox.isPending ? (
                <Spinner label="Loading emergencies…" />
            ) : inbox.isError && !inbox.data ? (
                inboxMissingProfile ? null : <ErrorState error={inbox.error} onRetry={() => inbox.refetch()} />
            ) : (
                <div className="console-grid">
                    <section className="stack" aria-labelledby="incoming-title">
                        <h2 id="incoming-title" className="console-column-title">
                            <Siren size={20} aria-hidden /> Incoming
                            <span className={`count-pill ${incoming.length ? "count-pill-danger" : ""}`}>
                                {incoming.length}
                            </span>
                        </h2>
                        {incoming.length === 0 ? (
                            <div className="card card-tight">
                                <EmptyState
                                    icon={Siren}
                                    title="No SOS waiting"
                                    description="New requests appear here instantly and the tab title flashes."
                                />
                            </div>
                        ) : (
                            incoming.map((emergency) => (
                                <IncomingCard
                                    key={emergency._id}
                                    emergency={emergency}
                                    hospitalCoordinates={hospitalCoordinates}
                                    clockSkewMs={clockSkewMs}
                                    notify={notify}
                                />
                            ))
                        )}
                    </section>

                    <section className="stack" aria-labelledby="active-title">
                        <h2 id="active-title" className="console-column-title">
                            <Activity size={20} aria-hidden /> Active
                            <span className="count-pill">{active.length}</span>
                        </h2>
                        {active.length === 0 ? (
                            <div className="card card-tight">
                                <EmptyState
                                    icon={Activity}
                                    title="No active emergencies"
                                    description="Accepted emergencies stay here until you complete them."
                                />
                            </div>
                        ) : (
                            active.map((emergency) => (
                                <ActiveCard
                                    key={emergency._id}
                                    emergency={emergency}
                                    hospitalCoordinates={hospitalCoordinates}
                                    notify={notify}
                                />
                            ))
                        )}
                    </section>
                </div>
            )}

            {inbox.dataUpdatedAt > 0 && (
                <p className="subtle">
                    Last updated {new Date(inbox.dataUpdatedAt).toLocaleTimeString("en-IN")}. Checks every 15 seconds
                    as a backup to live updates.
                </p>
            )}
        </div>
    );
};
