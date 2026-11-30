import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";

import { TIMELINE_STEPS } from "../lib/emergency";
import { formatTime } from "../lib/format";
import { colors, space } from "../theme";

export const EmergencyTimeline = ({ emergency }) => {
    const { t } = useTranslation("sos");
    const currentIndex = TIMELINE_STEPS.findIndex((step) => step.status === emergency.status);

    return (
        <View accessibilityRole="list" accessibilityLabel={t("timeline.label")}>
            {TIMELINE_STEPS.map((step, index) => {
                const timestamp = emergency[step.timestamp];
                const done = Boolean(timestamp) || index < currentIndex;
                const current = index === currentIndex;
                const stepLabel = t(`timeline.steps.${step.status}`);
                let label;
                if (done && timestamp) label = t("timeline.stepDoneAt", { step: stepLabel, time: formatTime(timestamp) });
                else if (done) label = t("timeline.stepDone", { step: stepLabel });
                else if (current) label = t("timeline.stepCurrent", { step: stepLabel });
                else label = t("timeline.stepPending", { step: stepLabel });

                return (
                    <View key={step.status} style={styles.step} accessible accessibilityLabel={label}>
                        <View style={[styles.dot, done && styles.dotDone, current && !done && styles.dotCurrent]}>
                            {done ? <Ionicons name="checkmark" size={16} color={colors.surface} /> : null}
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.label, !done && !current && styles.pending]}>{stepLabel}</Text>
                            {timestamp ? <Text style={styles.time}>{formatTime(timestamp)}</Text> : null}
                        </View>
                    </View>
                );
            })}
        </View>
    );
};

const styles = StyleSheet.create({
    step: { flexDirection: "row", gap: space.md, alignItems: "center", minHeight: 40 },
    dot: {
        width: 26,
        height: 26,
        borderRadius: 13,
        backgroundColor: colors.background,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: "center",
        justifyContent: "center",
    },
    dotDone: { backgroundColor: colors.success, borderColor: colors.success },
    dotCurrent: { borderColor: colors.brand, borderWidth: 3 },
    label: { fontSize: 15, color: colors.text, fontWeight: "600" },
    pending: { color: colors.subtle, fontWeight: "400" },
    time: { fontSize: 13, color: colors.muted },
});
