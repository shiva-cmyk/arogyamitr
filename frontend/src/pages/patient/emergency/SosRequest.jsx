import { useState } from "react";
import { LocateFixed, MapPinOff, Siren } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../../lib/api";
import { Alert, Button, Card, TextArea } from "../../../components/ui";
import { isProfileMissing, keys } from "../patientData";
import { EMERGENCY_TYPES } from "./emergencyUtils";

// Location failures, by kind. Each body ends with the 108/112 fallback.
const GEO_ERRORS = {
    unsupported: { titleKey: "geoError.unsupportedTitle", bodyKey: "geoError.unsupportedBody" },
    denied: { titleKey: "geoError.deniedTitle", bodyKey: "geoError.deniedBody" },
    unavailable: { titleKey: "geoError.unavailableTitle", bodyKey: "geoError.unavailableBody" },
};

const getPosition = (options) =>
    new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options));

// High accuracy first (GPS); if that times out or isn't available indoors,
// accept a coarser, recent fix rather than failing.
const locate = async () => {
    if (!("geolocation" in navigator)) {
        throw Object.assign(new Error("unsupported"), { kind: "unsupported" });
    }

    try {
        return await getPosition({ enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
    } catch (error) {
        if (error.code === 1) throw Object.assign(new Error("denied"), { kind: "denied" });
    }

    try {
        return await getPosition({ enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
    } catch (error) {
        throw Object.assign(new Error("unavailable"), { kind: error.code === 1 ? "denied" : "unavailable" });
    }
};

const createEmergency = (body) => api("/emergencies", { method: "POST", body });

export const SosRequest = ({ onCreated }) => {
    const { t } = useTranslation("emergency");
    const queryClient = useQueryClient();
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
            position = await locate();
        } catch (error) {
            setPhase("idle");
            setProblem({ kind: error.kind || "unavailable" });
            return;
        }

        setPhase("sending");

        const body = {
            patientLocation: {
                type: "Point",
                coordinates: [position.coords.longitude, position.coords.latitude],
            },
            emergencyType,
            description: description.trim() || undefined,
        };

        try {
            let emergency;
            try {
                emergency = await createEmergency(body);
            } catch (error) {
                if (!isProfileMissing(error)) throw error;
                // Never block an SOS on paperwork: create an empty profile
                // and send again. Details can be filled in later.
                await api("/patients/profile", { method: "POST", body: {} });
                queryClient.invalidateQueries({ queryKey: keys.profile });
                emergency = await createEmergency(body);
            }

            setPhase("idle");
            onCreated(emergency);
        } catch (error) {
            setPhase("idle");
            setProblem({ kind: "send", message: error.message });
        }
    };

    const busy = phase !== "idle";
    const geoProblem = problem && GEO_ERRORS[problem.kind];

    return (
        <div className="stack">
            <Card>
                <div className="stack" style={{ alignItems: "center", textAlign: "center" }}>
                    <p className="muted" style={{ maxWidth: 460 }}>
                        {t("request.intro")}
                    </p>

                    <button
                        type="button"
                        className="sos-button"
                        onClick={send}
                        disabled={busy}
                        aria-busy={busy || undefined}
                        aria-describedby="sos-status"
                        style={{
                            width: "min(220px, 60vw)",
                            aspectRatio: "1 / 1",
                            fontSize: "2rem",
                            color: "var(--surface)",
                            cursor: busy ? "progress" : "pointer",
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: "var(--space-2)",
                            boxShadow: "0 0 0 10px var(--danger-50), var(--shadow)",
                            opacity: busy ? 0.85 : 1,
                            textAlign: "center",
                            lineHeight: 1.15,
                            padding: "var(--space-3)",
                        }}
                    >
                        <Siren size={48} aria-hidden />
                        {phase === "idle" ? (problem ? t("request.buttonTryAgain") : t("request.buttonSos")) : t("request.buttonSending")}
                    </button>

                    <div id="sos-status" role="status" aria-live="assertive" className="stack-sm" style={{ alignItems: "center" }}>
                        {phase === "locating" && (
                            <span className="row" style={{ justifyContent: "center" }}>
                                <span className="spinner" aria-hidden />
                                <LocateFixed size={18} aria-hidden /> {t("request.locating")}
                            </span>
                        )}
                        {phase === "sending" && (
                            <span className="row" style={{ justifyContent: "center" }}>
                                <span className="spinner" aria-hidden /> {t("request.sending")}
                            </span>
                        )}
                        {phase === "idle" && !problem && (
                            <span className="subtle">{t("request.pressOnce")}</span>
                        )}
                    </div>
                </div>
            </Card>

            {geoProblem && (
                <Alert tone="danger" icon={MapPinOff} title={t(geoProblem.titleKey)}>
                    {t(geoProblem.bodyKey)}
                </Alert>
            )}
            {problem?.kind === "send" && (
                <Alert tone="danger" title={t("request.sendFailedTitle")}>
                    {t("request.sendFailedBody", { message: problem.message })}
                </Alert>
            )}

            <Card title={t("request.moreTitle")}>
                <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }} disabled={busy}>
                    <legend style={{ fontWeight: 600, marginBottom: "var(--space-2)" }}>{t("request.whatsHappening")}</legend>
                    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "var(--space-2)" }}>
                        {EMERGENCY_TYPES.map((type) => (
                            <button
                                key={type.value}
                                type="button"
                                className="slot"
                                aria-pressed={emergencyType === type.value}
                                onClick={() => setEmergencyType(type.value)}
                                style={{ minHeight: 44 }}
                            >
                                {t(type.labelKey)}
                            </button>
                        ))}
                    </div>
                </fieldset>
                <div style={{ marginTop: "var(--space-4)" }}>
                    <TextArea
                        label={t("request.notesLabel")}
                        placeholder={t("request.notesPlaceholder")}
                        maxLength={1000}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        disabled={busy}
                    />
                </div>
                <p className="subtle" style={{ marginTop: "var(--space-2)" }}>
                    {t("request.chooseFirst")}
                </p>
            </Card>

            {phase === "idle" && problem && (
                <Button variant="danger" size="lg" block onClick={send}>
                    {t("request.retryButton")}
                </Button>
            )}
        </div>
    );
};
