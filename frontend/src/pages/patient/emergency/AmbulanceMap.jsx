import { useEffect, useMemo } from "react";
import L from "leaflet";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import { useTranslation } from "react-i18next";

import { hasCoordinates } from "./emergencyUtils";

// Leaflet's default marker images don't resolve under Vite, so draw simple
// labelled pins instead. The label is a short translated word; escape it
// since it goes into raw HTML.
const escapeHtml = (text) =>
    String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const pin = (label, color) =>
    L.divIcon({
        className: "",
        iconSize: [36, 36],
        iconAnchor: [18, 18],
        popupAnchor: [0, -18],
        html: `<div style="width:36px;height:36px;border-radius:50%;background:${color};color:#fff;border:3px solid #fff;box-shadow:0 2px 6px rgb(0 0 0 / 35%);display:flex;align-items:center;justify-content:center;font:700 12px/1 system-ui,sans-serif">${escapeHtml(label)}</div>`,
    });

const FitToPoints = ({ ambulance, patient }) => {
    const map = useMap();
    const [ambLng, ambLat] = ambulance;
    const [patLng, patLat] = patient || [];

    useEffect(() => {
        if (patLat !== undefined) {
            map.fitBounds(
                [
                    [ambLat, ambLng],
                    [patLat, patLng],
                ],
                { padding: [40, 40], maxZoom: 16 }
            );
        } else {
            map.setView([ambLat, ambLng], map.getZoom());
        }
    }, [map, ambLat, ambLng, patLat, patLng]);

    return null;
};

// Live map of the ambulance (and the patient's SOS location).
// Coordinates are GeoJSON order: [longitude, latitude].
const AmbulanceMap = ({ coordinates, patientCoordinates }) => {
    const { t } = useTranslation("emergency");
    const ambulanceLabel = t("map.ambulancePin");
    const patientLabel = t("map.patientPin");
    const ambulanceIcon = useMemo(() => pin(ambulanceLabel, "#dc2626"), [ambulanceLabel]);
    const patientIcon = useMemo(() => pin(patientLabel, "#1d4ed8"), [patientLabel]);

    if (!hasCoordinates(coordinates)) {
        return <p className="muted">{t("map.waiting")}</p>;
    }

    const [lng, lat] = coordinates;
    const patient = hasCoordinates(patientCoordinates) ? patientCoordinates : null;

    return (
        <div
            role="region"
            aria-label={t("map.regionLabel")}
            style={{ borderRadius: "var(--radius)", overflow: "hidden", border: "1px solid var(--border)" }}
        >
            <MapContainer center={[lat, lng]} zoom={15} style={{ height: 320, width: "100%" }}>
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                <FitToPoints ambulance={coordinates} patient={patient} />
                <Marker position={[lat, lng]} icon={ambulanceIcon}>
                    <Popup>{t("map.ambulancePopup")}</Popup>
                </Marker>
                {patient && (
                    <Marker position={[patient[1], patient[0]]} icon={patientIcon}>
                        <Popup>{t("map.patientPopup")}</Popup>
                    </Marker>
                )}
            </MapContainer>
        </div>
    );
};

export default AmbulanceMap;
