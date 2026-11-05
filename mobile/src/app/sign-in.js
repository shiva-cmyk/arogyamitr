import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth/AuthContext";
import { CallButtons } from "../components/CallButtons";
import { Banner, Button, Screen } from "../components/ui";
import { colors, radius, space, TOUCH } from "../theme";

export default function SignIn() {
    const { login, notice } = useAuth();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);

    const submit = async () => {
        if (!email.trim() || !password) {
            setError("Enter your email and password.");
            return;
        }
        setBusy(true);
        setError(null);
        try {
            await login(email, password);
        } catch (e) {
            setError(e.message);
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
                            Arogya Mitra
                        </Text>
                        <Text style={styles.tagline}>Your health, your doctors, and help in an emergency.</Text>
                    </View>

                    {notice ? <Banner tone="warning">{notice}</Banner> : null}
                    {error ? <Banner tone="danger" title="Couldn't sign in">{error}</Banner> : null}

                    <View style={{ gap: space.md }}>
                        <Text style={styles.label} nativeID="emailLabel">
                            Email
                        </Text>
                        <TextInput
                            value={email}
                            onChangeText={setEmail}
                            autoCapitalize="none"
                            autoComplete="email"
                            keyboardType="email-address"
                            textContentType="username"
                            accessibilityLabel="Email"
                            accessibilityLabelledBy="emailLabel"
                            style={styles.input}
                            returnKeyType="next"
                        />
                        <Text style={styles.label} nativeID="passwordLabel">
                            Password
                        </Text>
                        <TextInput
                            value={password}
                            onChangeText={setPassword}
                            secureTextEntry
                            autoComplete="password"
                            textContentType="password"
                            accessibilityLabel="Password"
                            accessibilityLabelledBy="passwordLabel"
                            style={styles.input}
                            returnKeyType="go"
                            onSubmitEditing={submit}
                        />
                        <Button title="Sign in" onPress={submit} loading={busy} />
                        <Text style={styles.small}>
                            New to Arogya Mitra? Create your account on the website, then sign in here.
                        </Text>
                    </View>

                    <View style={{ gap: space.sm, marginTop: space.lg }}>
                        <Text style={styles.label}>In an emergency, call now:</Text>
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
