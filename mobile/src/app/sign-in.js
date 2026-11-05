import { useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth/AuthContext";
import { CallButtons } from "../components/CallButtons";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { Banner, Button, Screen } from "../components/ui";
import { errorMessage } from "../lib/errors";
import { colors, radius, space, TOUCH } from "../theme";

export default function SignIn() {
    const { t } = useTranslation("auth");
    const { login, notice } = useAuth();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    // An Error (server message or app i18n key), kept as an object so it is
    // re-translated if the patient switches language.
    const [error, setError] = useState(null);

    const submit = async () => {
        if (!email.trim() || !password) {
            setError({ i18nKey: "auth:signIn.missingFields" });
            return;
        }
        setBusy(true);
        setError(null);
        try {
            await login(email, password);
        } catch (e) {
            setError(e);
        } finally {
            setBusy(false);
        }
    };

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
                <Screen>
                    <View style={{ gap: space.xs, marginTop: space.xl }}>
                        <Text style={styles.brand} accessibilityRole="header">
                            {t("common:app.name")}
                        </Text>
                        <Text style={styles.tagline}>{t("signIn.tagline")}</Text>
                    </View>

                    <LanguageSwitcher />

                    {notice ? <Banner tone="warning">{t(notice)}</Banner> : null}
                    {error ? <Banner tone="danger" title={t("signIn.failedTitle")}>{errorMessage(error, t)}</Banner> : null}

                    <View style={{ gap: space.md }}>
                        <Text style={styles.label} nativeID="emailLabel">
                            {t("signIn.email")}
                        </Text>
                        <TextInput
                            value={email}
                            onChangeText={setEmail}
                            autoCapitalize="none"
                            autoComplete="email"
                            keyboardType="email-address"
                            textContentType="username"
                            accessibilityLabel={t("signIn.email")}
                            accessibilityLabelledBy="emailLabel"
                            style={styles.input}
                            returnKeyType="next"
                        />
                        <Text style={styles.label} nativeID="passwordLabel">
                            {t("signIn.password")}
                        </Text>
                        <TextInput
                            value={password}
                            onChangeText={setPassword}
                            secureTextEntry
                            autoComplete="password"
                            textContentType="password"
                            accessibilityLabel={t("signIn.password")}
                            accessibilityLabelledBy="passwordLabel"
                            style={styles.input}
                            returnKeyType="go"
                            onSubmitEditing={submit}
                        />
                        <Button title={t("signIn.submit")} onPress={submit} loading={busy} />
                        <Text style={styles.small}>{t("signIn.newHere")}</Text>
                    </View>

                    <View style={{ gap: space.sm, marginTop: space.lg }}>
                        <Text style={styles.label}>{t("signIn.emergencyLabel")}</Text>
                        <CallButtons />
                    </View>
                </Screen>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    brand: { fontSize: 30, fontWeight: "800", color: colors.brand },
    tagline: { fontSize: 16, color: colors.muted },
    label: { fontSize: 15, fontWeight: "700", color: colors.text },
    input: {
        minHeight: TOUCH,
        borderWidth: 1.5,
        borderColor: colors.border,
        borderRadius: radius.sm,
        paddingHorizontal: space.md,
        fontSize: 16,
        backgroundColor: colors.surface,
        color: colors.text,
    },
    small: { fontSize: 14, color: colors.muted },
});
