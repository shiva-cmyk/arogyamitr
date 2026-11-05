import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { endpoints, isProfileMissing } from "../../api";
import { AmbulanceMap } from "../../components/AmbulanceMap";
import { CallButtons, PhoneLink } from "../../components/CallButtons";
import { EmergencyTimeline } from "../../components/EmergencyTimeline";
import { Banner, Button, Card, Chip, Muted, Screen } from "../../components/ui";
import {
    applyStatusPayload,
    CANCEL_REASONS,
    DEFAULT_CANCEL_REASON,
    EMERGENCY_TYPES,
    etaText,
    findActiveEmergency,
    hasCoordinates,
    NON_CANCELLABLE,
    statusHeadline,
    TERMINAL,
} from "../../lib/emergency";
import { errorMessage } from "../../lib/errors";
import { formatTime, humanize } from "../../lib/format";
import { LOCATION_ERRORS, locateForSos } from "../../lib/locate";
import { useApiData } from "../../lib/useApiData";
import { socket, useSocketEvent } from "../../realtime/socket";
import { colors, radius, space, TOUCH } from "../../theme";

const createEmergency = async (body) => {
    try {
        return await endpoints.createEmergency(body);
    } catch (error) {
        if (!isProfileMissing(error)) throw error;
        // Never block an SOS on paperwork (same rule as the web app).
        await endpoints.createEmptyProfile();
        return endpoints.createEmergency(body);
    }
};

const SosRequest = ({ onCreated }) => {
    const { t } = useTranslation("sos");
    const [emergencyType, setEmergencyType] = useState("MEDICAL");
    const [description, setDescription] = useState("");
    // idle | locating | sending
    const [phase, setPhase] = useState("idle");
    const [problem, setProblem] = useState(null);

    const send = async () => {
        setProblem(null);
        setPhase("locating");

        let position;
        try {
            position = await locateForSos();
        } catch (error) {
            setPhase("idle");
            setProblem({ kind: error.kind || "unavailable" });
            return;
        }

        setPhase("sending");
        try {
            const emergency = await createEmergency({
                patientLocation: {
                    type: "Point",
                    coordinates: [position.coords.longitude, position.coords.latitude],
                },
                emergencyType,
                description: description.trim() || undefined,
            });
            setPhase("idle");
            onCreated(emergency, position.approximate);
        } catch (error) {
            setPhase("idle");
            setProblem({ kind: "send", error });
        }
    };

    const busy = phase !== "idle";
    const locationProblem = problem && LOCATION_ERRORS[problem.kind];
    let buttonText = t("request.buttonSos");
    if (busy) buttonText = t("request.buttonSending");
    else if (problem) buttonText = t("request.buttonTryAgain");

    return (
        <View style={{ gap: space.lg }}>
            <Card>
                <Muted style={{ textAlign: "center" }}>{t("request.intro")}</Muted>
                <Pressable
                    onPress={send}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={busy ? t("request.sendingLabel") : t("request.sendLabel")}
                    accessibilityHint={t("request.sendHint")}
                    accessibilityState={{ busy, disabled: busy }}
                    style={({ pressed }) => [styles.sosButton, (pressed || busy) && { opacity: 0.85 }]}
                >
                    {busy ? <ActivityIndicator color={colors.surface} size="large" /> : <Ionicons name="alert-circle" size={56} color={colors.surface} />}
                    <Text style={styles.sosLabel} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6}>
                        {buttonText}
                    </Text>
                </Pressable>
                <Text style={styles.status} accessibilityLiveRegion="assertive">
                    {phase === "locating" ? t("request.locating") : null}
                    {phase === "sending" ? t("request.sending") : null}
                    {phase === "idle" && !problem ? t("request.pressOnce") : null}
                </Text>
            </Card>

            {locationProblem ? (
                <Banner tone="danger" title={t(locationProblem.titleKey)}>
                    {t(locationProblem.bodyKey)}
                </Banner>
            ) : null}
            {problem?.kind === "send" ? (
                <Banner tone="danger" title={t("request.sendFailedTitle")}>
                    {t("request.sendFailedBody", { message: errorMessage(problem.error, t) })}
                </Banner>
            ) : null}

            <Card title={t("request.moreTitle")}>
                <Text style={styles.question}>{t("request.whatsHappening")}</Text>
                <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={t("request.whatsHappening")}>
                    {EMERGENCY_TYPES.map((type) => (
                        <Chip
                            key={type}
                            label={t(`type.${type}`)}
                            selected={emergencyType === type}
                            onPress={() => setEmergencyType(type)}
                        />
                    ))}
                </View>
                <Text style={styles.question} nativeID="sosDescription">
                    {t("request.notesLabel")}
                </Text>
                <TextInput
                    value={description}
                    onChangeText={setDescription}
                    placeholder={t("request.notesPlaceholder")}
                    placeholderTextColor={colors.subtle}
                    maxLength={1000}
                    multiline
                    editable={!busy}
                    accessibilityLabel={t("request.notesLabel")}
                    accessibilityLabelledBy="sosDescription"
                    style={styles.input}
                />
                <Muted>{t("request.chooseFirst")}</Muted>
            </Card>
        </View>
    );
};

const LiveTracking = ({ emergency, onUpdate, onEnded, reload }) => {
    const { t } = useTranslation("sos");
    const id = emergency._id;
    const [connected, setConnected] = useState(socket.connected);
    const [joined, setJoined] = useState("joining");
    const [liveLocation, setLiveLocation] = useState(null);
    const [cancelling, setCancelling] = useState(false);

    // Join the emergency's room now and after every reconnect (rooms don't
    // survive a dropped connection), and catch up on missed updates.
    useEffect(() => {
        const join = () => {
            socket.emit("join_emergency", id, (response) => setJoined(response?.success ? "joined" : "failed"));
            reload();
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
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    useSocketEvent("emergency:status", (payload) => {
        if (String(payload?.emergencyId) !== String(id)) return;
        const next = applyStatusPayload(emergency, payload);
        onUpdate(next);

        // A new hospital or ambulance arrives as a bare id: refetch for
        // names and phone numbers.
        const isBareId = (value) => Boolean(value) && typeof value !== "object";
        if (isBareId(next.hospitalId) || isBareId(next.ambulanceId) || TERMINAL.includes(payload.status)) reload();
        if (TERMINAL.includes(payload.status)) onEnded(next);
    });

    useSocketEvent("ambulance:location", (payload) => {
        if (String(payload?.emergencyId) !== String(id) || !hasCoordinates(payload.coordinates)) return;
        setLiveLocation({ coordinates: payload.coordinates, updatedAt: payload.updatedAt });
    });

    const cancel = (reason) => {
        setCancelling(true);
        endpoints
            .cancelEmergency(id, reason)
            .then((updated) => onEnded({ ...emergency, ...updated, status: "CANCELLED" }))
            .catch((error) => Alert.alert(t("cancel.failedTitle"), t("cancel.failedBody", { message: errorMessage(error, t) })))
            .finally(() => setCancelling(false));
    };

    // Inline confirmation (Android alerts allow only three buttons).
    const [confirming, setConfirming] = useState(false);
    // The English reason sent to the server (see CANCEL_REASONS).
    const [reason, setReason] = useState(null);

    const headline = statusHeadline(emergency, t);
    const hospital = typeof emergency.hospitalId === "object" ? emergency.hospitalId : null;
    const ambulance = typeof emergency.ambulanceId === "object" ? emergency.ambulanceId : null;
    const stored = ambulance?.currentLocation?.coordinates;
    const ambulanceCoordinates = liveLocation?.coordinates || (hasCoordinates(stored) ? stored : null);
    const eta = etaText(emergency, ambulanceCoordinates, t);
    const live = connected && joined === "joined";

    let hospitalName = t("tracking.noHospital");
    if (hospital?.hospitalName) hospitalName = hospital.hospitalName;
    else if (emergency.hospitalId) hospitalName = t("tracking.hospitalFallback");

    let connectionText = t("tracking.liveOn");
    if (!live) connectionText = connected ? t("tracking.connecting") : t("tracking.reconnecting");

    return (
        <View style={{ gap: space.lg }}>
            <Banner tone={headline.tone} title={headline.title}>
                <Text style={styles.headlineDetail}>{headline.detail}</Text>
                {eta ? <Text style={styles.eta}>{eta}</Text> : null}
                <Text style={styles.headlineMeta}>
                    {t("tracking.summary", {
                        type: t(`type.${emergency.emergencyType}`, { defaultValue: humanize(emergency.emergencyType) }),
                        time: formatTime(emergency.createdAt),
                    })}
                </Text>
            </Banner>

            <Card title={t("tracking.whoHelping")}>
                <View style={{ gap: space.xs }}>
                    <Text style={styles.strong}>{hospitalName}</Text>
                    {hospital ? (
                        <Muted>{emergency.status === "REQUESTED" ? t("tracking.waitingAccept") : t("tracking.handling")}</Muted>
                    ) : null}
                    <PhoneLink phone={hospital?.phone} label={t("call.hospital", { phone: hospital?.phone })} />
                </View>
                <View style={{ gap: space.xs }}>
                    {ambulance ? (
                        <>
                            <Text style={styles.strong}>{t("tracking.ambulance", { vehicle: ambulance.vehicleNumber })}</Text>
                            {ambulance.driverName ? <Muted>{t("tracking.driver", { name: ambulance.driverName })}</Muted> : null}
                            <PhoneLink phone={ambulance.driverPhone} label={t("call.driver", { phone: ambulance.driverPhone })} />
                        </>
                    ) : (
                        <Muted>{t("tracking.noAmbulance")}</Muted>
                    )}
                </View>
            </Card>

            {ambulance ? (
                <Card title={t("tracking.locationTitle")}>
                    <AmbulanceMap ambulanceCoordinates={ambulanceCoordinates} patientCoordinates={emergency.patientLocation?.coordinates} />
                    {liveLocation?.updatedAt ? <Muted>{t("tracking.updatedAt", { time: formatTime(liveLocation.updatedAt) })}</Muted> : null}
                </Card>
            ) : null}

            <Card title={t("tracking.progress")}>
                <EmergencyTimeline emergency={emergency} />
            </Card>

            <View style={styles.connection} accessibilityLiveRegion="polite">
                <Ionicons name={live ? "wifi" : "cloud-offline"} size={18} color={colors.muted} />
                <Muted style={{ flex: 1 }}>{connectionText}</Muted>
            </View>
            {joined === "failed" ? (
                <Banner tone="warning" title={t("tracking.liveUnavailableTitle")}>
                    {t("tracking.liveUnavailableBody")}
                </Banner>
            ) : null}

            {!NON_CANCELLABLE.includes(emergency.status) && !confirming ? (
                <Button title={t("cancel.button")} variant="ghost" onPress={() => setConfirming(true)} />
            ) : null}
            {!NON_CANCELLABLE.includes(emergency.status) && confirming ? (
                <Card title={t("cancel.title")}>
                    <Muted>{t("cancel.body")}</Muted>
                    <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={t("cancel.reasonLabel")}>
                        {CANCEL_REASONS.map((item) => (
                            <Chip
                                key={item.value}
                                label={t(item.labelKey)}
                                selected={reason === item.value}
                                onPress={() => setReason(item.value)}
                            />
                        ))}
                    </View>
                    <Button title={t("cancel.keep")} variant="primary" onPress={() => setConfirming(false)} />
                    <Button
                        title={t("cancel.confirm")}
                        variant="danger"
                        loading={cancelling}
                        onPress={() => cancel(reason || DEFAULT_CANCEL_REASON)}
                    />
                </Card>
            ) : null}
        </View>
    );
};

// SAFETY-CRITICAL. The 108/112 buttons render first and unconditionally, so
// no loading state or failure below can stand between a patient and help.
export default function SosScreen() {
    const { t } = useTranslation("sos");
    // Polling backs up the socket in case live updates are missed.
    const emergencies = useApiData(endpoints.myEmergencies, { intervalMs: 15000 });
    const [ended, setEnded] = useState(null);
    const [approximate, setApproximate] = useState(false);
    const active = findActiveEmergency(emergencies.data);

    const replace = (emergency) =>
        emergencies.setData((list) => [emergency, ...(list || []).filter((item) => item._id !== emergency._id)]);

    const endedHeadline = ended && !active ? statusHeadline(ended, t) : null;

    return (
        <Screen refreshing={emergencies.refreshing} onRefresh={emergencies.refresh}>
            <CallButtons />

            {endedHeadline ? (
                <Banner tone="info" title={endedHeadline.title}>
                    {endedHeadline.detail || " "}
                </Banner>
            ) : null}

            {emergencies.loading ? <Muted>{t("page.checking")}</Muted> : null}
            {emergencies.error && !active ? (
                <Banner tone="warning" title={t("page.checkFailedTitle")}>
                    {t("page.checkFailedBody", { message: errorMessage(emergencies.error, t) })}
                </Banner>
            ) : null}
            {active && approximate ? (
                <Banner tone="warning" title={t("location.approximateTitle")}>
                    {t("location.approximateBody")}
                </Banner>
            ) : null}

            {active ? (
                <LiveTracking
                    key={active._id}
                    emergency={active}
                    onUpdate={replace}
                    reload={emergencies.reload}
                    onEnded={(emergency) => {
                        setEnded(emergency);
                        replace(emergency);
                        emergencies.reload();
                    }}
                />
            ) : (
                <SosRequest
                    onCreated={(emergency, isApproximate) => {
                        setEnded(null);
                        setApproximate(isApproximate);
                        replace(emergency);
                        // Refetch for the populated hospital (name, phone).
                        emergencies.reload();
                    }}
                />
            )}
        </Screen>
    );
}

const styles = StyleSheet.create({
    sosButton: {
        alignSelf: "center",
        width: 200,
        height: 200,
        maxWidth: "80%",
        borderRadius: 100,
        backgroundColor: colors.dangerStrong,
        alignItems: "center",
        justifyContent: "center",
        gap: space.xs,
        borderWidth: 10,
        borderColor: colors.dangerSoft,
        paddingHorizontal: space.md,
    },
    sosLabel: { color: colors.surface, fontSize: 32, fontWeight: "900", textAlign: "center" },
    status: { textAlign: "center", color: colors.muted, fontSize: 15, minHeight: 22 },
    question: { fontSize: 15, fontWeight: "700", color: colors.text },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    input: {
        minHeight: TOUCH * 2,
        borderWidth: 1.5,
        borderColor: colors.border,
        borderRadius: radius.sm,
        padding: space.md,
        fontSize: 16,
        textAlignVertical: "top",
        color: colors.text,
    },
    strong: { fontSize: 16, fontWeight: "700", color: colors.text },
    headlineDetail: { fontSize: 15, color: colors.text },
    headlineMeta: { fontSize: 13, color: colors.muted },
    eta: { fontSize: 16, fontWeight: "700", color: colors.text },
    connection: { flexDirection: "row", alignItems: "center", gap: space.sm },
});
