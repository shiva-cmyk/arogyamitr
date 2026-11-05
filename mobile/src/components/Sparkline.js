import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";

import { formatDecimal } from "../lib/format";
import { colors, space } from "../theme";

// A tiny bar chart of daily values (no chart library needed). The values
// are also exposed as text for screen readers.
export const Sparkline = ({ points, unit, height = 44 }) => {
    const { t } = useTranslation("health");
    const values = points.map((p) => p.value).filter((v) => Number.isFinite(v));
    if (values.length === 0) return null;

    const max = Math.max(...values);
    const min = Math.min(...values);
    const span = max - min || 1;
    const description = points
        .filter((p) => Number.isFinite(p.value))
        .map((p) => t("vitals.chartPoint", { day: p.label, value: formatDecimal(p.value), unit }))
        .join(", ");

    return (
        <View accessible accessibilityLabel={t("vitals.chartLabel", { count: points.length, values: description })}>
            <View style={[styles.bars, { height }]}>
                {points.map((point) => (
                    <View key={point.label} style={styles.barSlot}>
                        {Number.isFinite(point.value) ? (
                            <View
                                style={[
                                    styles.bar,
                                    { height: Math.max(4, ((point.value - min) / span) * (height - 8) + 4) },
                                ]}
                            />
                        ) : (
                            <View style={styles.gap} />
                        )}
                    </View>
                ))}
            </View>
            <View style={styles.labels}>
                {points.map((point) => (
                    <Text key={point.label} style={styles.label} numberOfLines={1}>
                        {point.short}
                    </Text>
                ))}
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    bars: { flexDirection: "row", alignItems: "flex-end", gap: space.xs },
    barSlot: { flex: 1, alignItems: "center", justifyContent: "flex-end", height: "100%" },
    bar: { width: "70%", backgroundColor: colors.brand, borderRadius: 3 },
    gap: { width: "70%", height: 2, backgroundColor: colors.border },
    labels: { flexDirection: "row", gap: space.xs, marginTop: 2 },
    label: { flex: 1, textAlign: "center", fontSize: 11, color: colors.subtle },
});
