import { Ionicons } from "@expo/vector-icons";
import { Alert, Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { EMERGENCY_NUMBERS } from "../config";
import { colors, radius, space } from "../theme";

export const callNumber = async (number) => {
    const url = `tel:${number}`;
    try {
        await Linking.openURL(url);
    } catch {
        Alert.alert("Couldn't start the call", `Please dial ${number} on your phone now.`);
    }
};

// SAFETY-CRITICAL: rendered first and unconditionally on the SOS screen.
// Uses nothing that can fail before the dialer opens: no network, no
// permission, no loading state.
export const CallButtons = ({ compact = false }) => (
    <View style={styles.row}>
        {EMERGENCY_NUMBERS.map(({ number, label, hint }) => (
            <Pressable
                key={number}
                onPress={() => callNumber(number)}
                accessibilityRole="button"
                accessibilityLabel={`${label}, ${hint}`}
                accessibilityHint="Opens your phone's dialer"
                style={({ pressed }) => [styles.button, compact && styles.compact, pressed && { opacity: 0.85 }]}
            >
                <Ionicons name="call" size={compact ? 20 : 24} color={colors.surface} />
                <View>
                    <Text style={styles.label}>{label}</Text>
                    {!compact && <Text style={styles.hint}>{hint}</Text>}
                </View>
            </Pressable>
        ))}
    </View>
);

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
    },
    compact: { minHeight: 52 },
    label: { color: colors.surface, fontSize: 18, fontWeight: "800" },
    hint: { color: colors.surface, fontSize: 13 },
    phoneLink: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.sm },
    phoneText: { color: colors.brand, fontSize: 16, fontWeight: "700" },
});
