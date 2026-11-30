import { useEffect } from "react";
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from "react-leaflet";
import { useTranslation } from "react-i18next";

import { realCoordinates } from "../hospital/hospitalApi";

const POINTS = [
    { kind: "patient", labelKey: "map.patient", color: "#dc2626" },
    { kind: "ambulance", labelKey: "map.ambulance", color: "#1d4ed8" },
    { kind: "hospital", labelKey: "map.hospital", color: "#0f766e" },
];

// Keeps every point in view as the ambulance moves.
const FitPoints = ({ coordinates }) => {
    const map = useMap();
    const key = JSON.stringify(coordinates);

    useEffect(() => {
        const latLngs = JSON.parse(key).map(([lng, lat]) => [lat, lng]);

        if (latLngs.length === 1) {
            map.setView(latLngs[0], 15);
        } else if (latLngs.length > 1) {
            map.fitBounds(latLngs, { padding: [32, 32], maxZoom: 16 });
        }
    }, [key, map]);

    return null;
};

// Patient, ambulance and hospital on one map. Turn-by-turn navigation is
// handed to Google Maps via the Navigate button; this is for orientation.
// Coordinates are GeoJSON order: [longitude, latitude].
export const DriverMap = ({ patient, ambulance, hospital }) => {
    const { t } = useTranslation("driver");
    const byKind = { patient, ambulance, hospital };
    const points = POINTS.map((p) => ({ ...p, coordinates: realCoordinates(byKind[p.kind]) })).filter(
        (p) => p.coordinates
    );

    if (points.length === 0) {
        return <p className="subtle">{t("map.empty")}</p>;
    }

    const [lng, lat] = points[0].coordinates;

    return (
        <div className="stack-sm">
            <div className="driver-map" role="img" aria-label={t("map.label")}>
                <MapContainer center={[lat, lng]} zoom={14} scrollWheelZoom={false} style={{ height: "100%", width: "100%" }}>
                    <TileLayer
                        attribution="&copy; OpenStreetMap contributors"
                        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />
                    <FitPoints coordinates={points.map((p) => p.coordinates)} />
                    {points.map((p) => (
                        <CircleMarker
                            key={p.kind}
                            center={[p.coordinates[1], p.coordinates[0]]}
                            radius={p.kind === "ambulance" ? 11 : 9}
                            pathOptions={{ color: "#fff", weight: 3, fillColor: p.color, fillOpacity: 1 }}
                        >
                            <Tooltip>{t(p.labelKey)}</Tooltip>
                        </CircleMarker>
                    ))}
                </MapContainer>
            </div>
            <div className="row subtle" style={{ gap: "var(--space-3)" }}>
                {points.map((p) => (
                    <span key={p.kind} className="row" style={{ gap: 4 }}>
                        <span aria-hidden className="legend-dot" style={{ background: p.color }} />
                        {t(p.labelKey)}
                    </span>
                ))}
            </div>
        </div>
    );
};
