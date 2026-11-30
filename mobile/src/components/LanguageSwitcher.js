import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { LANGUAGES } from "../i18n/languages";
import { useLanguage } from "../i18n/useLanguage";
import { colors, radius, space, TOUCH } from "../theme";

// Each language is shown in its own script (English / हिन्दी / తెలుగు) so a
// patient who can't read the current language can still find theirs.
export const LanguageSwitcher = () => {
    const { t } = useTranslation();
    const { language, change, saveFailed } = useLanguage();

    return (
        <View style={{ gap: space.sm }}>
            <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t("common:language.choose")}>
                {LANGUAGES.map((option) => {
                    const selected = option.code === language;
                    return (
                        <Pressable
                            key={option.code}
                            onPress={() => (selected ? null : change(option.code))}
                            accessibilityRole="radio"
                            accessibilityLabel={option.label}
                            accessibilityLanguage={option.locale}
                            accessibilityState={{ selected, checked: selected }}
                            style={({ pressed }) => [styles.option, selected && styles.selected, pressed && { opacity: 0.85 }]}
                        >
                            <Text style={[styles.text, selected && styles.textSelected]}>{option.label}</Text>
                        </Pressable>
                    );
                })}
            </View>
            {saveFailed ? (
                <Text style={styles.note} accessibilityLiveRegion="polite">
                    {t("common:language.saveFailed")}
                </Text>
            ) : null}
        </View>
    );
};

const styles = StyleSheet.create({
    row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    option: {
        minHeight: TOUCH,
        minWidth: 96,
        paddingHorizontal: space.md,
        borderRadius: radius.pill,
        borderWidth: 1.5,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        alignItems: "center",
        justifyContent: "center",
    },
    selected: { borderColor: colors.brand, backgroundColor: colors.background },
    text: { fontSize: 16, color: colors.text },
    textSelected: { color: colors.brand, fontWeight: "700" },
    note: { fontSize: 14, color: colors.muted },
});
