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

import { api } from "../../lib/api";
import { formatDateTime, formatRelative, formatTime } from "../../lib/format";
import { Alert, Badge, Button, Card, QueryState, TextArea } from "../ui";
import { MessagesPanel } from "./MessagesPanel";
import { STATUS_TEXT, mediaErrorMessage } from "./consultUtils";
import { useCallSession, useLocalMedia } from "./useConsultCall";
import "./consult.css";

const consultationKey = (appointmentId) => ["consultation", appointmentId];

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

const MediaToggles = ({ toggles }) => (
    <>
        <Button
            variant="secondary"
            disabled={!toggles.hasMic}
            onClick={toggles.toggleMic}
        >
            {toggles.micOn ? <Mic size={18} aria-hidden /> : <MicOff size={18} aria-hidden />}
            {toggles.micOn ? "Mute" : "Unmute"}
        </Button>
        <Button
            variant="secondary"
            disabled={!toggles.hasCam}
            onClick={toggles.toggleCam}
        >
            {toggles.camOn ? <Video size={18} aria-hidden /> : <VideoOff size={18} aria-hidden />}
            {toggles.camOn ? "Stop camera" : "Start camera"}
        </Button>
    </>
);

const RelayWarning = () => (
    <Alert tone="warning" icon={WifiOff} title="Video may not connect on some networks">
        No relay (TURN) server is set up, so the call needs a direct connection. Office, hospital
        and some mobile networks block this. If the call doesn't connect, try another network
        (for example, your phone's mobile data) or use Messages.
    </Alert>
);

const ConsentCheckbox = ({ doctorName, checked, onChange, recordedAt }) => (
    <label className="row consult-check">
        <input
            type="checkbox"
            checked={checked || Boolean(recordedAt)}
            disabled={Boolean(recordedAt)}
            onChange={(event) => onChange(event.target.checked)}
        />
        <span>
            I consent to a video consultation with {doctorName}.
            <span className="subtle" style={{ display: "block" }}>
                The doctor may ask you to visit in person if needed. The consultation is recorded in
                your medical record (no audio or video is stored).
                {recordedAt ? ` Consent recorded ${formatDateTime(recordedAt)}.` : ""}
            </span>
        </span>
    </label>
);

// Camera/microphone preview, permissions and (for patients) consent.
const PreCall = ({ info, media, toggles, onJoin }) => {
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
                        <VideoView stream={media.stream} muted label="Your camera preview" className="consult-video consult-mirror" />
                    ) : (
                        <div className="consult-placeholder" role="status">
                            {media.pending ? "Asking for your camera and microphone…" : "Camera is off"}
                        </div>
                    )}
                </div>
                {media.stream && (
                    <div className="consult-controls">
                        <MediaToggles toggles={toggles} />
                    </div>
                )}
                {media.error && (
                    <Alert tone="danger" title="Camera or microphone unavailable">
                        <div className="stack-sm">
                            <span>{mediaErrorMessage(media.error)}</span>
                            <span className="row">
                                <Button size="sm" variant="secondary" onClick={media.retry}>
                                    <RefreshCw size={16} aria-hidden /> Try again
                                </Button>
                                {!withoutMedia && (
                                    <Button size="sm" variant="ghost" onClick={() => setWithoutMedia(true)}>
                                        Join without camera or microphone
                                    </Button>
                                )}
                            </span>
                        </div>
                    </Alert>
                )}
            </div>

            <Card title="Ready to join?">
                <div className="stack">
                    <p>
                        {isPatient ? appointment.doctorName : appointment.patientName} ·{" "}
                        {formatDateTime(appointment.appointmentDate)}
                    </p>
                    {ice.data && ice.data.relay === false && <RelayWarning />}
                    {isPatient ? (
                        <ConsentCheckbox
                            doctorName={appointment.doctorName || "the doctor"}
                            checked={consent}
                            onChange={setConsent}
                            recordedAt={recordedAt}
                        />
                    ) : (
                        <p className="subtle">
                            Once the patient joins, confirm their identity on camera before starting the
                            consultation.
                        </p>
                    )}
                    {recordConsent.error && <Alert tone="danger">{recordConsent.error.message}</Alert>}
                    <Button
                        size="lg"
                        block
                        disabled={!mediaReady || !consentReady}
                        loading={recordConsent.isPending}
                        onClick={join}
                    >
                        <Video size={20} aria-hidden /> Join video call
                    </Button>
                    {!consentReady && <span className="subtle">Tick the consent box to join.</span>}
                </div>
            </Card>
        </div>
    );
};

const DoctorPanel = ({ info, peerPresent, onCompleted }) => {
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
        <Card title="Consultation">
            <div className="stack">
                <label className="row consult-check">
                    <input
                        type="checkbox"
                        checked={Boolean(confirmedAt)}
                        disabled={Boolean(confirmedAt) || !patientSeen || confirm.isPending}
                        onChange={(event) => event.target.checked && confirm.mutate()}
                    />
                    <span>
                        I have confirmed the patient's identity
                        <span className="subtle" style={{ display: "block" }}>
                            {confirmedAt
                                ? `Confirmed ${formatTime(confirmedAt)}.`
                                : patientSeen
                                  ? "Check their name, age and a photo ID on camera."
                                  : "Available once the patient joins."}
                        </span>
                    </span>
                </label>
                {confirm.error && <Alert tone="danger">{confirm.error.message}</Alert>}

                <TextArea
                    label="Consultation notes"
                    hint="Private to you. Saved with the consultation record."
                    maxLength={2000}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    error={save.error?.errors?.doctorNotes}
                />
                <div className="row">
                    <Button variant="secondary" size="sm" loading={save.isPending} onClick={() => save.mutate()}>
                        Save notes
                    </Button>
                    {save.isSuccess && !save.isPending && <span className="subtle" role="status">Saved</span>}
                </div>

                <Button
                    block
                    loading={complete.isPending}
                    disabled={callStarted && !confirmedAt}
                    onClick={() => complete.mutate()}
                >
                    <CheckCircle2 size={18} aria-hidden /> Complete consultation
                </Button>
                {callStarted && !confirmedAt && (
                    <span className="subtle">Confirm the patient's identity before completing.</span>
                )}
                {complete.error && <Alert tone="danger">{complete.error.message}</Alert>}
            </div>
        </Card>
    );
};

const CompletedPanel = ({ info, links }) => {
    const isDoctor = info.role === "DOCTOR";

    return (
        <Card>
            <div className="stack" style={{ alignItems: "center", textAlign: "center" }}>
                <CheckCircle2 size={40} aria-hidden style={{ color: "var(--success-600)" }} />
                <h2>Consultation completed</h2>
                {isDoctor ? (
                    <>
                        <p className="muted">Write the prescription now while the consultation is fresh.</p>
                        <div className="row" style={{ justifyContent: "center" }}>
                            <Link to={links.back} className="btn btn-secondary">Back to appointments</Link>
                            <Link to={links.prescribe(info.appointment._id)} className="btn btn-primary">
                                <ClipboardPen size={18} aria-hidden /> Write prescription
                            </Link>
                        </div>
                    </>
                ) : (
                    <>
                        <p className="muted">
                            {info.appointment.doctorName || "Your doctor"} has completed the consultation. If a
                            prescription is issued, it appears under Prescriptions. You can still send messages
                            for 7 days.
                        </p>
                        <div className="row" style={{ justifyContent: "center" }}>
                            <Link to={links.back} className="btn btn-secondary">Back to appointments</Link>
                            {links.prescriptions && (
                                <Link to={links.prescriptions} className="btn btn-primary">Prescriptions</Link>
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
    const { role, appointment } = info;
    const otherName = role === "PATIENT" ? appointment.doctorName || "Doctor" : appointment.patientName || "Patient";
    const [completed, setCompleted] = useState(false);
    const call = useCallSession({ appointmentId: String(appointment._id), role, stream, active: true });

    if (completed || call.status === "ended") {
        return <CompletedPanel info={info} links={links} />;
    }

    const statusText =
        call.status === "waiting" ? `Waiting for ${otherName} to join` : STATUS_TEXT[call.status];
    const showRejoin = ["left", "replaced", "error"].includes(call.status);

    return (
        <div className="consult-layout">
            <div className="stack">
                <div className="consult-stage">
                    {call.remoteStream ? (
                        <VideoView stream={call.remoteStream} label={`Video of ${otherName}`} className="consult-video" />
                    ) : (
                        <div className="consult-placeholder">
                            {!call.peerPresent
                                ? `${otherName} hasn't joined yet`
                                : call.status === "connected"
                                  ? `Connected. ${otherName}'s camera and microphone are off.`
                                  : `Connecting to ${otherName}…`}
                        </div>
                    )}
                    {stream && !showRejoin && (
                        <VideoView stream={stream} muted label="Your camera" className="consult-self consult-mirror" />
                    )}
                </div>

                <div className="consult-statusbar">
                    <span role="status" aria-live="polite">
                        <Badge tone={STATUS_TONE[call.status]}>{statusText}</Badge>
                        {call.message && <span className="subtle"> {call.message}</span>}
                    </span>
                </div>

                {call.relay === false && ["failed", "reconnecting"].includes(call.status) && <RelayWarning />}

                {showRejoin ? (
                    <div className="consult-controls">
                        <Link to={links.back} className="btn btn-secondary">
                            <ArrowLeft size={18} aria-hidden /> Back to appointments
                        </Link>
                        <Button onClick={onRejoin}>
                            <Video size={18} aria-hidden /> {call.status === "replaced" ? "Use this tab" : "Rejoin"}
                        </Button>
                    </div>
                ) : (
                    <div className="consult-controls">
                        <MediaToggles toggles={toggles} />
                        {call.status === "failed" && (
                            <Button variant="secondary" onClick={call.retry}>
                                <RefreshCw size={18} aria-hidden /> Reconnect
                            </Button>
                        )}
                        <Button variant="danger" onClick={call.hangUp}>
                            <PhoneOff size={18} aria-hidden /> Leave call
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
                                <ShieldCheck size={16} aria-hidden style={{ verticalAlign: "-3px" }} /> Teleconsultation
                            </strong>
                            <span className="subtle">
                                Video goes directly between you and {otherName}; it is not recorded. Not for
                                emergencies: call 108 or 112.
                            </span>
                        </div>
                    </Card>
                )}
                <Card title="Messages" tight>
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
    const { window: timing, appointment, role } = info;
    const otherName = role === "PATIENT" ? appointment.doctorName || "Doctor" : appointment.patientName || "Patient";
    const early = timing.reason?.code === "TOO_EARLY";

    return (
        <div className="consult-layout">
            <Card>
                <div className="stack">
                    <Alert tone={early ? "info" : "warning"} icon={Clock} title={timing.reason?.message}>
                        {early
                            ? `The room opens at ${formatTime(timing.opensAt)} (${formatRelative(timing.opensAt)}). This page updates automatically.`
                            : `Appointment time: ${formatDateTime(appointment.appointmentDate)}.`}
                    </Alert>
                    <Link to={links.back} className="btn btn-secondary" style={{ alignSelf: "flex-start" }}>
                        <ArrowLeft size={18} aria-hidden /> Back to appointments
                    </Link>
                </div>
            </Card>
            <Card title="Messages" tight>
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
