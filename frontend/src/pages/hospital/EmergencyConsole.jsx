import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, BellRing, RefreshCw, Siren, Volume2, VolumeX, Wifi, WifiOff, X } from "lucide-react";

import "./hospital.css";
import { api } from "../../lib/api";
import { formatDateParts } from "../../lib/format";
import { statusLabel } from "../../lib/labels";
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
const useTitleFlash = (count, text) => {
    useEffect(() => {
        if (!count) return undefined;

        const original = document.title;
        let on = false;
        const id = setInterval(() => {
            on = !on;
            document.title = on ? text : original;
        }, 1000);

        return () => {
            clearInterval(id);
            document.title = original;
        };
    }, [count, text]);
};

const PROFILE_LINK = <Link to="/hospital/profile" />;

const StatusBanners = ({ profile, inboxError }) => {
    const { t } = useTranslation("hospital");

    if (profile.isPending) return null;

    if (profile.error?.status === 404 || inboxError?.status === 404) {
        return (
            <Alert tone="danger" icon={Siren} title={t("console.banner.setupTitle")}>
                <Trans t={t} i18nKey="console.banner.setupBody" components={{ link: PROFILE_LINK }} />
            </Alert>
        );
    }

    const hospital = profile.data;
    if (!hospital) return null;

    return (
        <>
            {!hospital.isVerified && (
                <Alert tone="danger" icon={Siren} title={t("console.banner.notVerifiedTitle")}>
                    <Trans
                        t={t}
                        i18nKey="console.banner.notVerifiedStatus"
                        values={{ status: statusLabel(hospital.verificationStatus || "PENDING") }}
                        components={{ strong: <strong /> }}
                    />{" "}
                    {hospital.verificationNote && (
                        <>{t("console.banner.notVerifiedNote", { note: hospital.verificationNote })} </>
                    )}
                    <Trans t={t} i18nKey="console.banner.notVerifiedBody" components={{ link: PROFILE_LINK }} />
                </Alert>
            )}
            {!hospital.emergencyAvailable && (
                <Alert tone="warning" icon={Siren} title={t("console.banner.emergencyOffTitle")}>
                    <Trans t={t} i18nKey="console.banner.emergencyOffBody" components={{ link: PROFILE_LINK }} />
                </Alert>
            )}
            {hospital.emergencyAvailable && !realCoordinates(hospital.location?.coordinates) && (
                <Alert tone="warning" icon={Siren} title={t("console.banner.locationMissingTitle")}>
                    <Trans t={t} i18nKey="console.banner.locationMissingBody" components={{ link: PROFILE_LINK }} />
                </Alert>
            )}
        </>
    );
};

const Notices = ({ notices, onDismiss }) => {
    const { t } = useTranslation("hospital");

    return (
        <div className="stack-sm" aria-live="polite">
            {notices.map((notice) => (
                <div key={notice.id} className={`alert alert-${notice.tone}`} style={{ alignItems: "center" }}>
                    <span style={{ flex: 1, fontWeight: 600 }}>{notice.text}</span>
                    <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t("console.dismiss")}
                        onClick={() => onDismiss(notice.id)}
                    >
                        <X size={16} />
                    </Button>
                </div>
            ))}
        </div>
    );
};

// Time with seconds, as the console refreshes several times a minute.
const clockTime = (value) => formatDateParts(value, { hour: "numeric", minute: "2-digit", second: "2-digit" });

export const EmergencyConsole = () => {
    const { t } = useTranslation("hospital");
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
            const reason = payload.cancellationReason;
            const key = `console.notice.cancelled${name ? "Named" : ""}${reason ? "Reason" : ""}`;
            notify("warning", t(key, { name, reason }));
        }
    });

    useSocketEvent("emergency:withdrawn", (payload) => {
        const name = nameFor(payload?.emergencyId);
        const reason = payload?.reason;
        refresh();
        const key = `console.notice.withdrawn${name ? "Named" : ""}${reason ? "Reason" : ""}`;
        notify("info", t(key, { name, reason }));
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

    useTitleFlash(incoming.length, t("console.tabTitle", { n: incoming.length }));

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
                title={t("console.title")}
                description={t("console.description")}
                actions={
                    <>
                        {connected ? (
                            <Badge tone="success"><Wifi size={14} aria-hidden /> {t("console.live")}</Badge>
                        ) : (
                            <Badge tone="warning"><WifiOff size={14} aria-hidden /> {t("console.reconnecting")}</Badge>
                        )}
                        {alarm.supported && (
                            <Button variant="secondary" size="sm" onClick={alarm.toggle} aria-pressed={alarm.enabled}>
                                {alarm.enabled ? <Volume2 size={16} aria-hidden /> : <VolumeX size={16} aria-hidden />}
                                {alarm.enabled ? t("console.soundOn") : t("console.turnSoundOn")}
                            </Button>
                        )}
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => inbox.refetch()}
                            aria-label={t("console.refreshInbox")}
                        >
                            <RefreshCw size={16} aria-hidden /> {t("common:actions.refresh")}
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
                        <span>{t("console.waiting", { count: incoming.length })}</span>
                    </div>
                )}
            </div>

            <Notices notices={notices} onDismiss={dismiss} />

            {inbox.isError && inbox.data && (
                <Alert tone="warning" title={t("console.refreshFailedTitle")}>
                    {t("console.refreshFailedBody", {
                        time: clockTime(inbox.dataUpdatedAt),
                        error: inbox.error.message,
                    })}
                </Alert>
            )}

            {inbox.isPending ? (
                <Spinner label={t("console.loading")} />
            ) : inbox.isError && !inbox.data ? (
                inboxMissingProfile ? null : <ErrorState error={inbox.error} onRetry={() => inbox.refetch()} />
            ) : (
                <div className="console-grid">
                    <section className="stack" aria-labelledby="incoming-title">
                        <h2 id="incoming-title" className="console-column-title">
                            <Siren size={20} aria-hidden /> {t("console.incoming")}
                            <span className={`count-pill ${incoming.length ? "count-pill-danger" : ""}`}>
                                {incoming.length}
                            </span>
                        </h2>
                        {incoming.length === 0 ? (
                            <div className="card card-tight">
                                <EmptyState
                                    icon={Siren}
                                    title={t("console.noIncomingTitle")}
                                    description={t("console.noIncomingDescription")}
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
                            <Activity size={20} aria-hidden /> {t("console.active")}
                            <span className="count-pill">{active.length}</span>
                        </h2>
                        {active.length === 0 ? (
                            <div className="card card-tight">
                                <EmptyState
                                    icon={Activity}
                                    title={t("console.noActiveTitle")}
                                    description={t("console.noActiveDescription")}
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
                <p className="subtle">{t("console.lastUpdated", { time: clockTime(inbox.dataUpdatedAt) })}</p>
            )}
        </div>
    );
};
