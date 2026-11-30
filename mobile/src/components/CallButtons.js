import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { Alert, Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { EMERGENCY_NUMBERS } from "../config";
import i18n from "../i18n";
import { colors, radius, space } from "../theme";

export const callNumber = async (number) => {
    const url = `tel:${number}`;
    try {
        await Linking.openURL(url);
    } catch {
        Alert.alert(i18n.t("sos:call.failedTitle"), i18n.t("sos:call.failedBody", { number }));
    }
};

// SAFETY-CRITICAL: rendered first and unconditionally on the SOS screen.
// Uses nothing that can fail before the dialer opens: no network, no
// permission, no loading state. Translations are bundled and synchronous.
export const CallButtons = ({ compact = false }) => {
    const { t } = useTranslation("sos");

    return (
        <View style={styles.row}>
            {EMERGENCY_NUMBERS.map(({ number, labelKey, hintKey, a11yKey }) => (
                <Pressable
                    key={number}
                    onPress={() => callNumber(number)}
                    accessibilityRole="button"
                    accessibilityLabel={t(a11yKey)}
                    accessibilityHint={t("call.dialerHint")}
                    style={({ pressed }) => [styles.button, compact && styles.compact, pressed && { opacity: 0.85 }]}
                >
                    <Ionicons name="call" size={compact ? 20 : 24} color={colors.surface} />
                    <View style={{ flexShrink: 1 }}>
                        <Text style={styles.label}>{t(labelKey)}</Text>
                        {!compact && <Text style={styles.hint}>{t(hintKey)}</Text>}
                    </View>
                </Pressable>
            ))}
        </View>
    );
};

export const PhoneLink = ({ phone, label }) =>
    phone ? (
        <Pressable
            onPress={() => callNumber(phone)}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={({ pressed }) => [styles.phoneLink, pressed && { opacity: 0.8 }]}
        >
            <Ionicons name="call-outline" size={18} color={colors.brand} />
            <Text style={styles.phoneText}>{label}</Text>
        </Pressable>
    ) : null;

const styles = StyleSheet.create({
    row: { flexDirection: "row", gap: space.md },
    button: {
        flex: 1,
        minHeight: 64,
        backgroundColor: colors.danger,
        borderRadius: radius.md,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: space.sm,
        paddingHorizontal: space.sm,
        paddingVertical: space.xs,
    },
    compact: { minHeight: 52 },
    label: { color: colors.surface, fontSize: 18, fontWeight: "800" },
    hint: { color: colors.surface, fontSize: 13 },
    phoneLink: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.sm },
    phoneText: { color: colors.brand, fontSize: 16, fontWeight: "700", flexShrink: 1 },
});
