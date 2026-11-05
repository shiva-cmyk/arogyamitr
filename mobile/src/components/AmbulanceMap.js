import { StyleSheet, Text, View } from "react-native";
import MapView, { Marker } from "react-native-maps";
import { useTranslation } from "react-i18next";

import { hasCoordinates } from "../lib/emergency";
import { colors, radius } from "../theme";

const toLatLng = ([longitude, latitude]) => ({ latitude, longitude });

// Patient and ambulance on one map. Coordinates are GeoJSON [lng, lat].
// Android release builds need GOOGLE_MAPS_ANDROID_KEY (see README).
export const AmbulanceMap = ({ ambulanceCoordinates, patientCoordinates }) => {
    const { t } = useTranslation("sos");
    const points = [ambulanceCoordinates, patientCoordinates].filter(hasCoordinates).map(toLatLng);

    if (points.length === 0) {
        return <Text style={{ color: colors.muted }}>{t("map.waiting")}</Text>;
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
            accessibilityLabel={t("map.label")}
        >
            <MapView style={StyleSheet.absoluteFill} region={region} toolbarEnabled={false}>
                {hasCoordinates(patientCoordinates) ? (
                    <Marker coordinate={toLatLng(patientCoordinates)} title={t("map.you")} pinColor="blue" />
                ) : null}
                {hasCoordinates(ambulanceCoordinates) ? (
                    <Marker coordinate={toLatLng(ambulanceCoordinates)} title={t("map.ambulance")} pinColor="red" />
                ) : null}
            </MapView>
        </View>
    );
};

const styles = StyleSheet.create({
    wrap: { height: 220, borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.background },
});
