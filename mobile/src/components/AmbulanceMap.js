import { StyleSheet, Text, View } from "react-native";
import MapView, { Marker } from "react-native-maps";

import { hasCoordinates } from "../lib/emergency";
import { colors, radius } from "../theme";

const toLatLng = ([longitude, latitude]) => ({ latitude, longitude });

// Patient and ambulance on one map. Coordinates are GeoJSON [lng, lat].
// Android release builds need GOOGLE_MAPS_ANDROID_KEY (see README).
export const AmbulanceMap = ({ ambulanceCoordinates, patientCoordinates }) => {
    const points = [ambulanceCoordinates, patientCoordinates].filter(hasCoordinates).map(toLatLng);

    if (points.length === 0) {
        return <Text style={{ color: colors.muted }}>The ambulance's location will appear here.</Text>;
    }

    const latitudes = points.map((p) => p.latitude);
    const longitudes = points.map((p) => p.longitude);
    const region = {
        latitude: (Math.min(...latitudes) + Math.max(...latitudes)) / 2,
        longitude: (Math.min(...longitudes) + Math.max(...longitudes)) / 2,
        latitudeDelta: Math.max(0.01, (Math.max(...latitudes) - Math.min(...latitudes)) * 1.6),
        longitudeDelta: Math.max(0.01, (Math.max(...longitudes) - Math.min(...longitudes)) * 1.6),
    };

    return (
        <View
            style={styles.wrap}
            accessible
            accessibilityLabel="Map showing the ambulance and your location"
        >
            <MapView style={StyleSheet.absoluteFill} region={region} toolbarEnabled={false}>
                {hasCoordinates(patientCoordinates) ? (
                    <Marker coordinate={toLatLng(patientCoordinates)} title="You" pinColor="blue" />
                ) : null}
                {hasCoordinates(ambulanceCoordinates) ? (
                    <Marker coordinate={toLatLng(ambulanceCoordinates)} title="Ambulance" pinColor="red" />
                ) : null}
            </MapView>
        </View>
    );
};

const styles = StyleSheet.create({
    wrap: { height: 220, borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.background },
});
