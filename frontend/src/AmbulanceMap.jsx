import { useEffect } from "react";
import {
    MapContainer,
    TileLayer,
    Marker,
    Popup,
    useMap,
} from "react-leaflet";

const MapUpdater = ({ ambulanceCoordinates }) => {
    const map = useMap();

    useEffect(() => {
        if (!ambulanceCoordinates) {
            return;
        }

        const [longitude, latitude] = ambulanceCoordinates;

        map.setView([latitude, longitude], map.getZoom());
    }, [ambulanceCoordinates, map]);

    return null;
};

const AmbulanceMap = ({
    coordinates,
    patientCoordinates,
}) => {
    if (!coordinates) {
        return <p>Waiting for ambulance location...</p>;
    }

    const [ambulanceLongitude, ambulanceLatitude] = coordinates;

    return (
        <MapContainer
            center={[
                ambulanceLatitude,
                ambulanceLongitude,
            ]}
            zoom={15}
            style={{
                height: "500px",
                width: "100%",
                borderRadius: "12px",
            }}
        >
            <TileLayer
                attribution="&copy; OpenStreetMap contributors"
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />

            <MapUpdater
                ambulanceCoordinates={coordinates}
            />

            {/* 🚑 Ambulance */}
            <Marker
                position={[
                    ambulanceLatitude,
                    ambulanceLongitude,
                ]}
            >
                <Popup>
                    🚑 <strong>Ambulance</strong>
                    <br />
                    Live location
                </Popup>
            </Marker>

            {/* 👤 Patient */}
            {patientCoordinates && (
                <Marker
                    position={[
                        patientCoordinates[1],
                        patientCoordinates[0],
                    ]}
                >
                    <Popup>
                        👤 <strong>Patient</strong>
                        <br />
                        Emergency location
                    </Popup>
                </Marker>
            )}
        </MapContainer>
    );
};

export default AmbulanceMap;