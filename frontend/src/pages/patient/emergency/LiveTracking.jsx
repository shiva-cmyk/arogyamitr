import { useEffect, useState } from "react";
import { Ambulance, AlertTriangle, Building2, Wifi, WifiOff } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../lib/api";
import { formatTime, humanize } from "../../../lib/format";
import { useSocketEvent } from "../../../lib/useSocketEvent";
import socket from "../../../socket";
import { Alert, Button, Card, Modal, Select } from "../../../components/ui";
import { keys } from "../patientData";
import AmbulanceMap from "./AmbulanceMap";
import EmergencyTimeline from "./EmergencyTimeline";
import { PhoneLink } from "./CallButtons";
import { NearbyHospitals } from "./NearbyHospitals";
import {
    applyStatusPayload,
    hasCoordinates,
    NON_CANCELLABLE,
    statusHeadline,
    TERMINAL,
} from "./emergencyUtils";

const CANCEL_REASONS = [
    "I'm feeling better",
    "Pressed SOS by mistake",
    "Going to hospital by my own transport",
    "Got help from someone else",
];

const CancelDialog = ({ emergency, onClose, onCancelled }) => {
    const queryClient = useQueryClient();
    const [reason, setReason] = useState("");

    const cancel = useMutation({
        mutationFn: () =>
            api(`/emergencies/${emergency._id}/cancel`, {
                method: "PUT",
                body: { reason: reason || "Cancelled by patient" },
            }),
        onSuccess: (updated) => {
            queryClient.invalidateQueries({ queryKey: keys.emergencies });
            onCancelled(updated);
        },
    });

    return (
        <Modal
            title="Cancel this emergency?"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Keep emergency active</Button>
                    <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
                        Yes, cancel it
                    </Button>
                </>
            }
        >
            <p>
                The hospital will stop and any ambulance on its way will be called back. Only cancel
                if you no longer need help.
            </p>
            <Select
                label="Reason (optional)"
                placeholder="Choose a reason"
                options={CANCEL_REASONS.map((text) => ({ value: text, label: text }))}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
            />
            {cancel.isError && (
                <Alert tone="danger" title="Couldn't cancel">{cancel.error.message}</Alert>
            )}
        </Modal>
    );
};

const ConnectionStatus = ({ connected, joined }) => {
    if (connected && joined === "joined") {
        return (
            <span className="row subtle" style={{ gap: 6 }}>
                <Wifi size={16} aria-hidden /> Live updates on
            </span>
        );
    }

    return (
        <span className="row subtle" style={{ gap: 6 }} role="status">
            <WifiOff size={16} aria-hidden />
            {connected ? "Connecting to live updates…" : "Reconnecting…"} Checking for updates every 15 seconds.
        </span>
    );
};

export const LiveTracking = ({ emergency, onEnded }) => {
    const queryClient = useQueryClient();
    const id = emergency._id;
    const [connected, setConnected] = useState(socket.connected);
    const [joined, setJoined] = useState("joining");
    const [liveLocation, setLiveLocation] = useState(null);
    const [confirmCancel, setConfirmCancel] = useState(false);

    // Join the emergency's room now and again after every reconnect (rooms
    // don't survive a dropped connection).
    useEffect(() => {
        const join = () => {
            socket.emit("join_emergency", id, (response) =>
                setJoined(response?.success ? "joined" : "failed")
            );
            // Catch up on anything missed while disconnected.
            queryClient.invalidateQueries({ queryKey: keys.emergencies });
        };
        const onConnect = () => {
            setConnected(true);
            join();
        };
        const onDisconnect = () => {
            setConnected(false);
            setJoined("joining");
        };

        if (socket.connected) join();
        else socket.connect();

        socket.on("connect", onConnect);
        socket.on("disconnect", onDisconnect);

        return () => {
            socket.off("connect", onConnect);
            socket.off("disconnect", onDisconnect);
        };
    }, [id, queryClient]);

    useSocketEvent("emergency:status", async (payload) => {
        if (String(payload?.emergencyId) !== String(id)) return;

        // A fetch that started before this change could land after it and
        // roll the screen back; drop it and refetch below if needed.
        await queryClient.cancelQueries({ queryKey: keys.emergencies });

        queryClient.setQueryData(keys.emergencies, (list) =>
            list?.map((item) => (item._id === id ? applyStatusPayload(item, payload) : item))
        );

        const updated = queryClient
            .getQueryData(keys.emergencies)
            ?.find((item) => item._id === id);
        const isBareId = (value) => Boolean(value) && typeof value !== "object";

        // A new hospital or ambulance arrives as a bare id; refetch for names
        // and phone numbers.
        if (
            !updated ||
            isBareId(updated.hospitalId) ||
            isBareId(updated.ambulanceId) ||
            TERMINAL.includes(payload.status)
        ) {
            queryClient.invalidateQueries({ queryKey: keys.emergencies });
        }

        if (TERMINAL.includes(payload.status)) {
            onEnded({ ...emergency, ...applyStatusPayload(emergency, payload) });
        }
    });

    useSocketEvent("ambulance:location", (payload) => {
        if (String(payload?.emergencyId) !== String(id) || !hasCoordinates(payload.coordinates)) return;
        setLiveLocation({
            coordinates: payload.coordinates,
            updatedAt: payload.updatedAt,
            etaMinutes: payload.etaMinutes ?? null,
            etaTarget: payload.etaTarget ?? null,
        });
    });

    const headline = statusHeadline(emergency);
    const hospital = typeof emergency.hospitalId === "object" ? emergency.hospitalId : null;
    const ambulance = typeof emergency.ambulanceId === "object" ? emergency.ambulanceId : null;
    const storedLocation = ambulance?.currentLocation?.coordinates;
    const ambulanceCoordinates = liveLocation?.coordinates || (hasCoordinates(storedLocation) ? storedLocation : null);
    // A live fix carries a fresher estimate than the last fetch.
    const eta = liveLocation?.etaMinutes
        ? { minutes: liveLocation.etaMinutes, target: liveLocation.etaTarget }
        : emergency.etaMinutes
          ? { minutes: emergency.etaMinutes, target: emergency.etaTarget }
          : null;
    const needsHospital =
        emergency.status === "REQUESTED" &&
        ["NO_HOSPITAL_AVAILABLE", "UNROUTED"].includes(emergency.routingStatus);
    const canCancel = !NON_CANCELLABLE.includes(emergency.status);

    return (
        <div className="stack">
            <div
                className={`alert alert-${headline.tone}`}
                role={headline.tone === "danger" ? "alert" : "status"}
                aria-live="polite"
                style={{ padding: "var(--space-4)" }}
            >
                {headline.tone === "danger" ? <AlertTriangle size={28} aria-hidden /> : <Ambulance size={28} aria-hidden />}
                <div className="stack-sm" style={{ flex: 1 }}>
                    <strong style={{ fontSize: "1.25rem" }}>{headline.title}</strong>
                    {headline.detail && <span>{headline.detail}</span>}
                    <span className="subtle">
                        {humanize(emergency.emergencyType)} · SOS sent at {formatTime(emergency.createdAt)}
                    </span>
                </div>
            </div>

            {needsHospital && <NearbyHospitals emergency={emergency} />}

            <div className="grid-2">
                <Card title="Who's helping you">
                    <div className="stack">
                        <div className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                            <Building2 size={22} aria-hidden style={{ flexShrink: 0, color: "var(--brand-600)" }} />
                            <div className="stack-sm" style={{ flex: 1 }}>
                                <strong>{hospital?.hospitalName || (emergency.hospitalId ? "Hospital" : "No hospital yet")}</strong>
                                {hospital && (
                                    <span className="subtle">
                                        {emergency.status === "REQUESTED" ? "Waiting for them to accept" : "Handling your emergency"}
                                        {hospital.address?.city ? ` · ${hospital.address.city}` : ""}
                                    </span>
                                )}
                                <div><PhoneLink phone={hospital?.phone} label={`Call hospital (${hospital?.phone})`} /></div>
                            </div>
                        </div>
                        <div className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                            <Ambulance size={22} aria-hidden style={{ flexShrink: 0, color: "var(--danger-600)" }} />
                            <div className="stack-sm" style={{ flex: 1 }}>
                                {ambulance ? (
                                    <>
                                        <strong className="mono">{ambulance.vehicleNumber}</strong>
                                        {ambulance.driverName && <span className="subtle">Driver: {ambulance.driverName}</span>}
                                        <div><PhoneLink phone={ambulance.driverPhone} label={`Call driver (${ambulance.driverPhone})`} /></div>
                                    </>
                                ) : (
                                    <span className="muted">An ambulance will appear here once assigned.</span>
                                )}
                            </div>
                        </div>
                    </div>
                </Card>

                <Card title="Progress">
                    <EmergencyTimeline emergency={emergency} />
                </Card>
            </div>

            {ambulance && (
                <Card title="Ambulance location">
                    <div className="stack-sm">
                        {eta && !TERMINAL.includes(emergency.status) && (
                            <p aria-live="polite" style={{ fontSize: "1.15rem" }}>
                                <strong>
                                    About {eta.minutes} min {eta.target === "HOSPITAL" ? "to the hospital" : "until the ambulance reaches you"}
                                </strong>
                                <br />
                                <span className="subtle">
                                    Estimate only, from straight-line distance at city speed. Traffic can change it.
                                </span>
                            </p>
                        )}
                        <AmbulanceMap
                            coordinates={ambulanceCoordinates}
                            patientCoordinates={emergency.patientLocation?.coordinates}
                        />
                        {liveLocation?.updatedAt && (
                            <span className="subtle">Updated {formatTime(liveLocation.updatedAt)}</span>
                        )}
                    </div>
                </Card>
            )}

            <div className="row-between">
                <ConnectionStatus connected={connected} joined={joined} />
                {canCancel && (
                    <Button variant="ghost" onClick={() => setConfirmCancel(true)}>
                        Cancel emergency
                    </Button>
                )}
            </div>
            {joined === "failed" && (
                <Alert tone="warning" title="Live updates unavailable">
                    We'll keep checking every 15 seconds. Call the hospital, 108 or 112 if you need an update.
                </Alert>
            )}

            {confirmCancel && (
                <CancelDialog
                    emergency={emergency}
                    onClose={() => setConfirmCancel(false)}
                    onCancelled={(updated) => {
                        setConfirmCancel(false);
                        onEnded({ ...emergency, ...updated, status: "CANCELLED" });
                    }}
                />
            )}
        </div>
    );
};
