import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from "react-leaflet";

import { realCoordinates } from "./hospitalApi";

const TONES = {
    patient: "#dc2626",
    hospital: "#0f766e",
    ambulance: "#1d4ed8",
};

// Keeps every point in view as they move.
const FitPoints = ({ points }) => {
    const map = useMap();
    const key = JSON.stringify(points.map((p) => p.coordinates));

    useEffect(() => {
        const latLngs = JSON.parse(key).map(([lng, lat]) => [lat, lng]);

        if (latLngs.length === 1) {
            map.setView(latLngs[0], 15);
        } else if (latLngs.length > 1) {
            map.fitBounds(latLngs, { padding: [24, 24], maxZoom: 16 });
        }
    }, [key, map]);

    return null;
};

// Static preview of the patient, our hospital and the ambulance. It has no
// focusable controls so it can be aria-hidden: the distance text and the
// directions link carry the same information. Circle markers avoid the
// need for marker image assets.
export const MiniMap = ({ patient, hospital, ambulance, height = 180 }) => {
    const { t } = useTranslation("hospital");
    const points = [
        { kind: "patient", labelKey: "map.patient", coordinates: realCoordinates(patient) },
        { kind: "hospital", labelKey: "map.hospital", coordinates: realCoordinates(hospital) },
        { kind: "ambulance", labelKey: "map.ambulance", coordinates: realCoordinates(ambulance) },
    ].filter((p) => p.coordinates);

    if (points.length === 0) {
        return <p className="subtle">{t("map.noLocation")}</p>;
    }

    const [lng, lat] = points[0].coordinates;

    return (
        <div className="stack-sm">
            <div
                style={{ height, borderRadius: "var(--radius)", overflow: "hidden", border: "1px solid var(--border)", isolation: "isolate" }}
                aria-hidden
            >
                <MapContainer
                    center={[lat, lng]}
                    zoom={14}
                    scrollWheelZoom={false}
                    zoomControl={false}
                    keyboard={false}
                    dragging={false}
                    touchZoom={false}
                    doubleClickZoom={false}
                    attributionControl
                    style={{ height: "100%", width: "100%" }}
                >
                    <TileLayer
                        attribution="&copy; OpenStreetMap contributors"
                        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />
                    <FitPoints points={points} />
                    {points.map((p) => (
                        <CircleMarker
                            key={p.kind}
                            center={[p.coordinates[1], p.coordinates[0]]}
                            radius={p.kind === "patient" ? 10 : 8}
                            pathOptions={{ color: "#fff", weight: 2, fillColor: TONES[p.kind], fillOpacity: 1 }}
                        >
                            <Tooltip>{t(p.labelKey)}</Tooltip>
                        </CircleMarker>
                    ))}
                </MapContainer>
            </div>
            <div className="row subtle" style={{ gap: "var(--space-3)" }}>
                {points.map((p) => (
                    <span key={p.kind} className="row" style={{ gap: 4 }}>
                        <span
                            aria-hidden
                            style={{ width: 10, height: 10, borderRadius: "50%", background: TONES[p.kind], display: "inline-block" }}
                        />
                        {t(p.labelKey)}
                    </span>
                ))}
            </div>
        </div>
    );
};
