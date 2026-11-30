import { useEffect, useState } from "react";
import { Ambulance, AlertTriangle, Building2, Wifi, WifiOff } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../../lib/api";
import { formatTime } from "../../../lib/format";
import { emergencyTypeLabel } from "../../../lib/labels";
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
    CANCEL_REASONS,
    DEFAULT_CANCEL_REASON,
    hasCoordinates,
    NON_CANCELLABLE,
    statusHeadline,
    TERMINAL,
} from "./emergencyUtils";

const CancelDialog = ({ emergency, onClose, onCancelled }) => {
    const { t } = useTranslation("emergency");
    const queryClient = useQueryClient();
    const [reason, setReason] = useState("");

    const cancel = useMutation({
        mutationFn: () =>
            api(`/emergencies/${emergency._id}/cancel`, {
                method: "PUT",
                body: { reason: reason || DEFAULT_CANCEL_REASON },
            }),
        onSuccess: (updated) => {
            queryClient.invalidateQueries({ queryKey: keys.emergencies });
            onCancelled(updated);
        },
    });

    return (
        <Modal
            title={t("cancel.title")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("cancel.keep")}</Button>
                    <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
                        {t("cancel.confirm")}
                    </Button>
                </>
            }
        >
            <p>{t("cancel.body")}</p>
            <Select
                label={t("cancel.reasonLabel")}
                placeholder={t("cancel.reasonPlaceholder")}
                options={CANCEL_REASONS.map((item) => ({ value: item.value, label: t(item.labelKey) }))}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
            />
            {cancel.isError && (
                <Alert tone="danger" title={t("cancel.failedTitle")}>{t("cancel.failedBody", { message: cancel.error.message })}</Alert>
            )}
        </Modal>
    );
};

const ConnectionStatus = ({ connected, joined }) => {
    const { t } = useTranslation("emergency");

    if (connected && joined === "joined") {
        return (
            <span className="row subtle" style={{ gap: 6 }}>
                <Wifi size={16} aria-hidden /> {t("tracking.liveOn")}
            </span>
        );
    }

    return (
        <span className="row subtle" style={{ gap: 6 }} role="status">
            <WifiOff size={16} aria-hidden />
            {connected ? t("tracking.connecting") : t("tracking.reconnecting")}
        </span>
    );
};

export const LiveTracking = ({ emergency, onEnded }) => {
    const { t } = useTranslation("emergency");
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

    const headline = statusHeadline(emergency, t);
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
    const waiting = emergency.status === "REQUESTED";
    const city = hospital?.address?.city;
    const hospitalRole = city
        ? t(waiting ? "tracking.waitingAcceptIn" : "tracking.handlingIn", { city })
        : t(waiting ? "tracking.waitingAccept" : "tracking.handling");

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
                        {t("tracking.summary", {
                            type: emergencyTypeLabel(emergency.emergencyType),
                            time: formatTime(emergency.createdAt),
                        })}
                    </span>
                </div>
            </div>

            {needsHospital && <NearbyHospitals emergency={emergency} />}

            <div className="grid-2">
                <Card title={t("tracking.whoHelping")}>
                    <div className="stack">
                        <div className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                            <Building2 size={22} aria-hidden style={{ flexShrink: 0, color: "var(--brand-600)" }} />
                            <div className="stack-sm" style={{ flex: 1 }}>
                                <strong>{hospital?.hospitalName || (emergency.hospitalId ? t("tracking.hospitalFallback") : t("tracking.noHospital"))}</strong>
                                {hospital && <span className="subtle">{hospitalRole}</span>}
                                <div><PhoneLink phone={hospital?.phone} label={t("call.hospital", { phone: hospital?.phone })} /></div>
                            </div>
                        </div>
                        <div className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                            <Ambulance size={22} aria-hidden style={{ flexShrink: 0, color: "var(--danger-600)" }} />
                            <div className="stack-sm" style={{ flex: 1 }}>
                                {ambulance ? (
                                    <>
                                        <strong className="mono">{ambulance.vehicleNumber}</strong>
                                        {ambulance.driverName && <span className="subtle">{t("tracking.driver", { name: ambulance.driverName })}</span>}
                                        <div><PhoneLink phone={ambulance.driverPhone} label={t("call.driver", { phone: ambulance.driverPhone })} /></div>
                                    </>
                                ) : (
                                    <span className="muted">{t("tracking.noAmbulance")}</span>
                                )}
                            </div>
                        </div>
                    </div>
                </Card>

                <Card title={t("tracking.progress")}>
                    <EmergencyTimeline emergency={emergency} />
                </Card>
            </div>

            {ambulance && (
                <Card title={t("tracking.locationTitle")}>
                    <div className="stack-sm">
                        {eta && !TERMINAL.includes(emergency.status) && (
                            <p aria-live="polite" style={{ fontSize: "1.15rem" }}>
                                <strong>
                                    {eta.target === "HOSPITAL"
                                        ? t("tracking.etaToHospital", { count: eta.minutes })
                                        : t("tracking.etaToPatient", { count: eta.minutes })}
                                </strong>
                                <br />
                                <span className="subtle">{t("tracking.etaNote")}</span>
                            </p>
                        )}
                        <AmbulanceMap
                            coordinates={ambulanceCoordinates}
                            patientCoordinates={emergency.patientLocation?.coordinates}
                        />
                        {liveLocation?.updatedAt && (
                            <span className="subtle">{t("tracking.updatedAt", { time: formatTime(liveLocation.updatedAt) })}</span>
                        )}
                    </div>
                </Card>
            )}

            <div className="row-between">
                <ConnectionStatus connected={connected} joined={joined} />
                {canCancel && (
                    <Button variant="ghost" onClick={() => setConfirmCancel(true)}>
                        {t("tracking.cancelButton")}
                    </Button>
                )}
            </div>
            {joined === "failed" && (
                <Alert tone="warning" title={t("tracking.liveUnavailableTitle")}>
                    {t("tracking.liveUnavailableBody")}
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
