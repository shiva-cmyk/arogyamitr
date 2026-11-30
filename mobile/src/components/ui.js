import { useTranslation } from "react-i18next";
import {
    ActivityIndicator,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from "react-native";

import { errorMessage } from "../lib/errors";
import { colors, radius, space, toneColors, TOUCH } from "../theme";

// Scrollable screen body with optional pull-to-refresh.
export const Screen = ({ children, refreshing = false, onRefresh, contentStyle }) => (
    <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.screenContent, contentStyle]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
            onRefresh ? (
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.brand]} />
            ) : undefined
        }
    >
        {children}
    </ScrollView>
);

export const Card = ({ title, action, children, style }) => (
    <View style={[styles.card, style]}>
        {(title || action) && (
            <View style={styles.cardHeader}>
                {title ? (
                    <Text style={styles.cardTitle} accessibilityRole="header">
                        {title}
                    </Text>
                ) : (
                    <View />
                )}
                {action}
            </View>
        )}
        {children}
    </View>
);

const BUTTON_VARIANTS = {
    primary: { bg: colors.brand, fg: colors.surface, border: colors.brand },
    secondary: { bg: colors.surface, fg: colors.brand, border: colors.brand },
    danger: { bg: colors.dangerStrong, fg: colors.surface, border: colors.dangerStrong },
    ghost: { bg: "transparent", fg: colors.brand, border: "transparent" },
};

export const Button = ({
    title,
    onPress,
    variant = "primary",
    loading = false,
    disabled = false,
    accessibilityLabel,
    accessibilityHint,
    style,
    icon,
}) => {
    const palette = BUTTON_VARIANTS[variant];
    const inactive = disabled || loading;

    return (
        <Pressable
            onPress={onPress}
            disabled={inactive}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel || title}
            accessibilityHint={accessibilityHint}
            accessibilityState={{ disabled: inactive, busy: loading }}
            style={({ pressed }) => [
                styles.button,
                { backgroundColor: palette.bg, borderColor: palette.border, opacity: inactive ? 0.6 : pressed ? 0.85 : 1 },
                style,
            ]}
        >
            {loading ? (
                <ActivityIndicator color={palette.fg} />
            ) : (
                <View style={styles.buttonInner}>
                    {icon}
                    <Text style={[styles.buttonText, { color: palette.fg }]}>{title}</Text>
                </View>
            )}
        </Pressable>
    );
};

export const Banner = ({ tone = "info", title, children, role }) => {
    const palette = toneColors[tone];
    return (
        <View
            style={[styles.banner, { backgroundColor: palette.bg, borderColor: palette.fg }]}
            accessibilityRole={role || (tone === "danger" ? "alert" : "summary")}
            accessibilityLiveRegion={tone === "danger" ? "assertive" : "polite"}
        >
            {title ? <Text style={[styles.bannerTitle, { color: palette.fg }]}>{title}</Text> : null}
            {typeof children === "string" ? (
                <Text style={[styles.bannerBody, { color: palette.fg }]}>{children}</Text>
            ) : (
                children
            )}
        </View>
    );
};

export const Chip = ({ label, selected, onPress, accessibilityLabel }) => (
    <Pressable
        onPress={onPress}
        accessibilityRole="radio"
        accessibilityLabel={accessibilityLabel || label}
        accessibilityState={{ selected, checked: selected }}
        style={({ pressed }) => [
            styles.chip,
            selected && styles.chipSelected,
            pressed && { opacity: 0.85 },
        ]}
    >
        <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
);

export const Row = ({ label, value, onPress, accessibilityLabel, accessibilityHint }) => {
    const content = (
        <>
            <Text style={styles.rowLabel}>{label}</Text>
            {value !== undefined && value !== null ? <Text style={styles.rowValue}>{value}</Text> : null}
        </>
    );

    return onPress ? (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel || label}
            accessibilityHint={accessibilityHint}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.background }]}
        >
            {content}
        </Pressable>
    ) : (
        <View style={styles.row} accessible accessibilityLabel={accessibilityLabel}>
            {content}
        </View>
    );
};

export const Loading = ({ label }) => {
    const { t } = useTranslation();
    const text = label || t("common:state.loading");
    return (
        <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel={text}>
            <ActivityIndicator color={colors.brand} />
            <Text style={styles.muted}>{text}</Text>
        </View>
    );
};

// Server messages are shown as returned; the app's own errors are translated.
export const ErrorState = ({ error, onRetry }) => {
    const { t } = useTranslation();
    return (
        <Banner tone="warning" title={t("common:errors.loadFailedTitle")}>
            <Text style={{ color: colors.warning }}>{errorMessage(error, t)}</Text>
            {onRetry ? (
                <Button title={t("common:actions.tryAgain")} variant="ghost" onPress={onRetry} style={{ alignSelf: "flex-start" }} />
            ) : null}
        </Banner>
    );
};

export const Empty = ({ children }) => <Text style={[styles.muted, { paddingVertical: space.sm }]}>{children}</Text>;

export const Muted = ({ children, style }) => <Text style={[styles.muted, style]}>{children}</Text>;

export const Heading = ({ children }) => (
    <Text style={styles.heading} accessibilityRole="header">
        {children}
    </Text>
);

export const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    screenContent: { padding: space.lg, gap: space.lg, paddingBottom: space.xl * 2 },
    card: {
        backgroundColor: colors.surface,
        borderRadius: radius.md,
        padding: space.lg,
        gap: space.md,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: colors.border,
    },
    cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm },
    cardTitle: { fontSize: 17, fontWeight: "700", color: colors.text, flexShrink: 1 },
    button: {
        minHeight: TOUCH,
        borderRadius: radius.sm,
        paddingHorizontal: space.lg,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1.5,
    },
    buttonInner: { flexDirection: "row", alignItems: "center", gap: space.sm },
    buttonText: { fontSize: 16, fontWeight: "700" },
    banner: { borderRadius: radius.sm, padding: space.md, gap: space.xs, borderLeftWidth: 4 },
    bannerTitle: { fontSize: 16, fontWeight: "700" },
    bannerBody: { fontSize: 15 },
    chip: {
        minHeight: TOUCH,
        paddingHorizontal: space.md,
        borderRadius: radius.pill,
        borderWidth: 1.5,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        justifyContent: "center",
    },
    chipSelected: { borderColor: colors.dangerStrong, backgroundColor: colors.dangerSoft },
    chipText: { fontSize: 15, color: colors.text },
    chipTextSelected: { color: colors.danger, fontWeight: "700" },
    row: {
        minHeight: TOUCH,
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        gap: space.md,
        paddingVertical: space.sm,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
    },
    rowLabel: { fontSize: 15, color: colors.text, flexShrink: 1 },
    rowValue: { fontSize: 15, color: colors.muted, fontWeight: "600", textAlign: "right", flexShrink: 1 },
    loading: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: space.md },
    muted: { color: colors.muted, fontSize: 15 },
    heading: { fontSize: 22, fontWeight: "800", color: colors.text },
});
