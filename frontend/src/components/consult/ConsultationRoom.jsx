import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
    ArrowLeft,
    CheckCircle2,
    ClipboardPen,
    Clock,
    Mic,
    MicOff,
    PhoneOff,
    RefreshCw,
    ShieldCheck,
    Video,
    VideoOff,
    WifiOff,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDateTime, formatRelative, formatTime } from "../../lib/format";
import { Alert, Badge, Button, Card, QueryState, TextArea } from "../ui";
import { MessagesPanel } from "./MessagesPanel";
import { STATUS_KEYS, mediaErrorKey } from "./consultUtils";
import { useCallSession, useLocalMedia } from "./useConsultCall";
import "./consult.css";

const consultationKey = (appointmentId) => ["consultation", appointmentId];

// The other person's name, or "Doctor" / "Patient" when it's missing.
const otherNameOf = (role, appointment, t) =>
    role === "PATIENT"
        ? appointment.doctorName || t("doctorFallback")
        : appointment.patientName || t("patientFallback");

const VideoView = ({ stream, muted, label, className }) => {
    const ref = useRef(null);

    useEffect(() => {
        const element = ref.current;
        if (element && element.srcObject !== stream) element.srcObject = stream || null;
    }, [stream]);

    return <video ref={ref} className={className} autoPlay playsInline muted={muted} aria-label={label} />;
};

// Mute / camera toggles that act on the local tracks directly.
const useTrackToggles = (stream) => {
    const [micOn, setMicOn] = useState(true);
    const [camOn, setCamOn] = useState(true);

    useEffect(() => {
        stream?.getAudioTracks().forEach((track) => {
            track.enabled = micOn;
        });
    }, [stream, micOn]);

    useEffect(() => {
        stream?.getVideoTracks().forEach((track) => {
            track.enabled = camOn;
        });
    }, [stream, camOn]);

    return {
        micOn,
        camOn,
        hasMic: Boolean(stream?.getAudioTracks().length),
        hasCam: Boolean(stream?.getVideoTracks().length),
        toggleMic: () => setMicOn((value) => !value),
        toggleCam: () => setCamOn((value) => !value),
    };
};

const MediaToggles = ({ toggles }) => {
    const { t } = useTranslation("consult");

    return (
        <>
            <Button
                variant="secondary"
                disabled={!toggles.hasMic}
                onClick={toggles.toggleMic}
            >
                {toggles.micOn ? <Mic size={18} aria-hidden /> : <MicOff size={18} aria-hidden />}
                {toggles.micOn ? t("controls.mute") : t("controls.unmute")}
            </Button>
            <Button
                variant="secondary"
                disabled={!toggles.hasCam}
                onClick={toggles.toggleCam}
            >
                {toggles.camOn ? <Video size={18} aria-hidden /> : <VideoOff size={18} aria-hidden />}
                {toggles.camOn ? t("controls.stopCamera") : t("controls.startCamera")}
            </Button>
        </>
    );
};

const RelayWarning = () => {
    const { t } = useTranslation("consult");

    return (
        <Alert tone="warning" icon={WifiOff} title={t("relayWarning.title")}>
            {t("relayWarning.body")}
        </Alert>
    );
};

const ConsentCheckbox = ({ doctorName, checked, onChange, recordedAt }) => {
    const { t } = useTranslation("consult");

    return (
        <label className="row consult-check">
            <input
                type="checkbox"
                checked={checked || Boolean(recordedAt)}
                disabled={Boolean(recordedAt)}
                onChange={(event) => onChange(event.target.checked)}
            />
            <span>
                {doctorName ? t("consent.label", { name: doctorName }) : t("consent.labelNoName")}
                <span className="subtle" style={{ display: "block" }}>
                    {recordedAt
                        ? t("consent.detailsRecorded", { date: formatDateTime(recordedAt) })
                        : t("consent.details")}
                </span>
            </span>
        </label>
    );
};

// Camera/microphone preview, permissions and (for patients) consent.
const PreCall = ({ info, media, toggles, onJoin }) => {
    const { t } = useTranslation("consult");
    const queryClient = useQueryClient();
    const { role, appointment, consultation } = info;
    const isPatient = role === "PATIENT";
    const recordedAt = consultation?.patientConsentRecordedAt;
    const [consent, setConsent] = useState(false);
    const [withoutMedia, setWithoutMedia] = useState(false);

    const ice = useQuery({
        queryKey: ["consultation-ice", appointment._id],
        queryFn: () => api(`/consultations/${appointment._id}/ice-servers`),
        staleTime: 300000,
        retry: false,
    });

    const recordConsent = useMutation({
        mutationFn: () =>
            api(`/consultations/${appointment._id}/consent`, { method: "POST", body: { consent: true } }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: consultationKey(String(appointment._id)) });
            onJoin();
        },
    });

    const mediaReady = Boolean(media.stream) || withoutMedia;
    const consentReady = !isPatient || Boolean(recordedAt) || consent;

    const join = () => {
        if (isPatient && !recordedAt) recordConsent.mutate();
        else onJoin();
    };

    return (
        <div className="consult-layout">
            <div className="stack">
                <div className="consult-stage">
                    {media.stream ? (
                        <VideoView stream={media.stream} muted label={t("preCall.previewLabel")} className="consult-video consult-mirror" />
                    ) : (
                        <div className="consult-placeholder" role="status">
                            {media.pending ? t("preCall.askingMedia") : t("preCall.cameraOff")}
                        </div>
                    )}
                </div>
                {media.stream && (
                    <div className="consult-controls">
                        <MediaToggles toggles={toggles} />
                    </div>
                )}
                {media.error && (
                    <Alert tone="danger" title={t("media.title")}>
                        <div className="stack-sm">
                            <span>{t(mediaErrorKey(media.error))}</span>
                            <span className="row">
                                <Button size="sm" variant="secondary" onClick={media.retry}>
                                    <RefreshCw size={16} aria-hidden /> {t("media.tryAgain")}
                                </Button>
                                {!withoutMedia && (
                                    <Button size="sm" variant="ghost" onClick={() => setWithoutMedia(true)}>
                                        {t("media.joinWithout")}
                                    </Button>
                                )}
                            </span>
                        </div>
                    </Alert>
                )}
            </div>

            <Card title={t("preCall.readyTitle")}>
                <div className="stack">
                    <p>
                        {t("preCall.summary", {
                            name: (isPatient ? appointment.doctorName : appointment.patientName) || "",
                            date: formatDateTime(appointment.appointmentDate),
                        })}
                    </p>
                    {ice.data && ice.data.relay === false && <RelayWarning />}
                    {isPatient ? (
                        <ConsentCheckbox
                            doctorName={appointment.doctorName}
                            checked={consent}
                            onChange={setConsent}
                            recordedAt={recordedAt}
                        />
                    ) : (
                        <p className="subtle">{t("preCall.doctorIdentityNote")}</p>
                    )}
                    {recordConsent.error && <Alert tone="danger">{recordConsent.error.message}</Alert>}
                    <Button
                        size="lg"
                        block
                        disabled={!mediaReady || !consentReady}
                        loading={recordConsent.isPending}
                        onClick={join}
                    >
                        <Video size={20} aria-hidden /> {t("joinVideoCall")}
                    </Button>
                    {!consentReady && <span className="subtle">{t("consent.tickToJoin")}</span>}
                </div>
            </Card>
        </div>
    );
};

const DoctorPanel = ({ info, peerPresent, onCompleted }) => {
    const { t } = useTranslation("consult");
    const queryClient = useQueryClient();
    const { appointment, consultation } = info;
    const id = String(appointment._id);
    const [notes, setNotes] = useState(consultation?.doctorNotes || "");
    const confirmedAt = consultation?.patientIdentityConfirmedAt;
    const patientSeen = peerPresent || Boolean(consultation?.patientJoinedAt);
    const callStarted = Boolean(consultation?.startedAt) || peerPresent;

    const refresh = () => queryClient.invalidateQueries({ queryKey: consultationKey(id) });

    const confirm = useMutation({
        mutationFn: () => api(`/consultations/${id}/identity`, { method: "POST", body: { confirmed: true } }),
        onSuccess: refresh,
    });

    const save = useMutation({
        mutationFn: () => api(`/consultations/${id}/notes`, { method: "PUT", body: { doctorNotes: notes } }),
        onSuccess: refresh,
    });

    const complete = useMutation({
        mutationFn: () =>
            api(`/consultations/${id}/complete`, {
                method: "POST",
                body: notes.trim() ? { doctorNotes: notes } : {},
            }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["doctor", "appointments"] });
            refresh();
            onCompleted();
        },
    });

    return (
        <Card title={t("doctorPanel.title")}>
            <div className="stack">
                <label className="row consult-check">
                    <input
                        type="checkbox"
                        checked={Boolean(confirmedAt)}
                        disabled={Boolean(confirmedAt) || !patientSeen || confirm.isPending}
                        onChange={(event) => event.target.checked && confirm.mutate()}
                    />
                    <span>
                        {t("doctorPanel.identityConfirmed")}
                        <span className="subtle" style={{ display: "block" }}>
                            {confirmedAt
                                ? t("doctorPanel.identityConfirmedAt", { time: formatTime(confirmedAt) })
                                : patientSeen
                                  ? t("doctorPanel.identityHowTo")
                                  : t("doctorPanel.identityAfterJoin")}
                        </span>
                    </span>
                </label>
                {confirm.error && <Alert tone="danger">{confirm.error.message}</Alert>}

                <TextArea
                    label={t("doctorPanel.notesLabel")}
                    hint={t("doctorPanel.notesHint")}
                    maxLength={2000}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    error={save.error?.errors?.doctorNotes}
                />
                <div className="row">
                    <Button variant="secondary" size="sm" loading={save.isPending} onClick={() => save.mutate()}>
                        {t("doctorPanel.saveNotes")}
                    </Button>
                    {save.isSuccess && !save.isPending && (
                        <span className="subtle" role="status">{t("common:state.saved")}</span>
                    )}
                </div>

                <Button
                    block
                    loading={complete.isPending}
                    disabled={callStarted && !confirmedAt}
                    onClick={() => complete.mutate()}
                >
                    <CheckCircle2 size={18} aria-hidden /> {t("doctorPanel.complete")}
                </Button>
                {callStarted && !confirmedAt && (
                    <span className="subtle">{t("doctorPanel.confirmBeforeComplete")}</span>
                )}
                {complete.error && <Alert tone="danger">{complete.error.message}</Alert>}
            </div>
        </Card>
    );
};

const CompletedPanel = ({ info, links }) => {
    const { t } = useTranslation("consult");
    const isDoctor = info.role === "DOCTOR";

    return (
        <Card>
            <div className="stack" style={{ alignItems: "center", textAlign: "center" }}>
                <CheckCircle2 size={40} aria-hidden style={{ color: "var(--success-600)" }} />
                <h2>{t("completed.title")}</h2>
                {isDoctor ? (
                    <>
                        <p className="muted">{t("completed.doctorBody")}</p>
                        <div className="row" style={{ justifyContent: "center" }}>
                            <Link to={links.back} className="btn btn-secondary">{t("backToAppointments")}</Link>
                            <Link to={links.prescribe(info.appointment._id)} className="btn btn-primary">
                                <ClipboardPen size={18} aria-hidden /> {t("completed.writePrescription")}
                            </Link>
                        </div>
                    </>
                ) : (
                    <>
                        <p className="muted">
                            {info.appointment.doctorName
                                ? t("completed.patientBody", { name: info.appointment.doctorName })
                                : t("completed.patientBodyNoName")}
                        </p>
                        <div className="row" style={{ justifyContent: "center" }}>
                            <Link to={links.back} className="btn btn-secondary">{t("backToAppointments")}</Link>
                            {links.prescriptions && (
                                <Link to={links.prescriptions} className="btn btn-primary">{t("completed.prescriptions")}</Link>
                            )}
                        </div>
                    </>
                )}
            </div>
        </Card>
    );
};

const STATUS_TONE = {
    connected: "success",
    reconnecting: "warning",
    failed: "danger",
    error: "danger",
};

// The live call. Mounted fresh (by key) for every join.
const InCall = ({ info, stream, toggles, links, onRejoin }) => {
    const { t } = useTranslation("consult");
    const { role, appointment } = info;
    const otherName = otherNameOf(role, appointment, t);
    const [completed, setCompleted] = useState(false);
    const call = useCallSession({ appointmentId: String(appointment._id), role, stream, active: true });

    if (completed || call.status === "ended") {
        return <CompletedPanel info={info} links={links} />;
    }

    const statusText =
        call.status === "waiting"
            ? t("call.waitingFor", { name: otherName })
            : STATUS_KEYS[call.status]
              ? t(STATUS_KEYS[call.status])
              : undefined;
    const callMessage = call.messageKey ? t(call.messageKey) : call.message;
    const showRejoin = ["left", "replaced", "error"].includes(call.status);

    return (
        <div className="consult-layout">
            <div className="stack">
                <div className="consult-stage">
                    {call.remoteStream ? (
                        <VideoView stream={call.remoteStream} label={t("call.videoOf", { name: otherName })} className="consult-video" />
                    ) : (
                        <div className="consult-placeholder">
                            {!call.peerPresent
                                ? t("call.notJoinedYet", { name: otherName })
                                : call.status === "connected"
                                  ? t("call.connectedNoMedia", { name: otherName })
                                  : t("call.connectingTo", { name: otherName })}
                        </div>
                    )}
                    {stream && !showRejoin && (
                        <VideoView stream={stream} muted label={t("call.yourCamera")} className="consult-self consult-mirror" />
                    )}
                </div>

                <div className="consult-statusbar">
                    <span role="status" aria-live="polite">
                        <Badge tone={STATUS_TONE[call.status]}>{statusText}</Badge>
                        {callMessage && <span className="subtle"> {callMessage}</span>}
                    </span>
                </div>

                {call.relay === false && ["failed", "reconnecting"].includes(call.status) && <RelayWarning />}

                {showRejoin ? (
                    <div className="consult-controls">
                        <Link to={links.back} className="btn btn-secondary">
                            <ArrowLeft size={18} aria-hidden /> {t("backToAppointments")}
                        </Link>
                        <Button onClick={onRejoin}>
                            <Video size={18} aria-hidden /> {call.status === "replaced" ? t("call.useThisTab") : t("call.rejoin")}
                        </Button>
                    </div>
                ) : (
                    <div className="consult-controls">
                        <MediaToggles toggles={toggles} />
                        {call.status === "failed" && (
                            <Button variant="secondary" onClick={call.retry}>
                                <RefreshCw size={18} aria-hidden /> {t("call.reconnect")}
                            </Button>
                        )}
                        <Button variant="danger" onClick={call.hangUp}>
                            <PhoneOff size={18} aria-hidden /> {t("call.leave")}
                        </Button>
                    </div>
                )}
            </div>

            <div className="stack">
                {role === "DOCTOR" ? (
                    <DoctorPanel info={info} peerPresent={call.peerPresent} onCompleted={() => setCompleted(true)} />
                ) : (
                    <Card tight>
                        <div className="stack-sm">
                            <strong>
                                <ShieldCheck size={16} aria-hidden style={{ verticalAlign: "-3px" }} /> {t("patientNotice.title")}
                            </strong>
                            <span className="subtle">{t("patientNotice.body", { name: otherName })}</span>
                        </div>
                    </Card>
                )}
                <Card title={t("messages.title")} tight>
                    <MessagesPanel appointmentId={String(appointment._id)} otherName={otherName} compact />
                </Card>
            </div>
        </div>
    );
};

// Pre-call -> call -> completed, with one camera stream for the whole visit.
const Room = ({ info, links }) => {
    const [joinCount, setJoinCount] = useState(0);
    const inCall = joinCount > 0;
    const media = useLocalMedia(true);
    const toggles = useTrackToggles(media.stream);

    if (!inCall) {
        return <PreCall info={info} media={media} toggles={toggles} onJoin={() => setJoinCount(1)} />;
    }

    return (
        <InCall
            key={joinCount}
            info={info}
            stream={media.stream}
            toggles={toggles}
            links={links}
            onRejoin={() => setJoinCount((value) => value + 1)}
        />
    );
};

// Why the room isn't open, plus messages so the two sides can still talk.
const RoomClosed = ({ info, links }) => {
    const { t } = useTranslation("consult");
    const { window: timing, appointment, role } = info;
    const otherName = otherNameOf(role, appointment, t);
    const early = timing.reason?.code === "TOO_EARLY";

    return (
        <div className="consult-layout">
            <Card>
                <div className="stack">
                    <Alert tone={early ? "info" : "warning"} icon={Clock} title={timing.reason?.message}>
                        {early
                            ? t("closed.opensAt", {
                                  time: formatTime(timing.opensAt),
                                  relative: formatRelative(timing.opensAt),
                              })
                            : t("closed.appointmentTime", { date: formatDateTime(appointment.appointmentDate) })}
                    </Alert>
                    <Link to={links.back} className="btn btn-secondary" style={{ alignSelf: "flex-start" }}>
                        <ArrowLeft size={18} aria-hidden /> {t("backToAppointments")}
                    </Link>
                </div>
            </Card>
            <Card title={t("messages.title")} tight>
                <MessagesPanel appointmentId={String(appointment._id)} otherName={otherName} compact />
            </Card>
        </div>
    );
};

// Video consultation screen for the appointment's patient or doctor.
// links: { back, prescribe?(appointmentId), prescriptions? }
export const ConsultationRoom = ({ appointmentId, links }) => {
    const info = useQuery({
        queryKey: consultationKey(appointmentId),
        queryFn: () => api(`/consultations/${appointmentId}`),
        // While waiting for the room to open, check twice a minute.
        refetchInterval: (query) =>
            query.state.data?.window?.reason?.code === "TOO_EARLY" ? 30000 : false,
        refetchOnWindowFocus: false,
        retry: false,
    });

    return (
        <QueryState query={info}>
            {(data) =>
                data.window.canJoin ? (
                    <Room info={data} links={links} />
                ) : data.appointment.status === "COMPLETED" ? (
                    <CompletedPanel info={data} links={links} />
                ) : (
                    <RoomClosed info={data} links={links} />
                )
            }
        </QueryState>
    );
};
