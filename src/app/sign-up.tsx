import { useState } from "react";
import { Link, router } from "expo-router";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useAuth } from "@/features/auth/auth-provider";

export default function SignUpScreen() {
  const { signUp } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (submitting) return;
    setError(null);
    if (password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      await signUp(email.trim(), password);
      router.replace("/verify-email");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create account.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.form}>
        <Text style={styles.kicker}>VAULT</Text>
        <Text style={styles.title}>Create your anonymous identity</Text>
        <TextInput autoCapitalize="none" autoComplete="email" keyboardType="email-address" onChangeText={setEmail} placeholder="Email" placeholderTextColor="#7D8090" style={styles.input} testID="sign-up-email" value={email} />
        <TextInput autoComplete="new-password" onChangeText={setPassword} placeholder="Password" placeholderTextColor="#7D8090" secureTextEntry style={styles.input} testID="sign-up-password" value={password} />
        <TextInput autoComplete="new-password" onChangeText={setConfirmation} placeholder="Confirm password" placeholderTextColor="#7D8090" secureTextEntry style={styles.input} testID="sign-up-confirm-password" value={confirmation} />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable accessibilityRole="button" disabled={submitting} onPress={submit} style={styles.button} testID="sign-up-submit">
          {submitting ? <ActivityIndicator color="#090A0F" /> : <Text style={styles.buttonText}>Create account</Text>}
        </Pressable>
        <Link href="/sign-in" style={styles.link}>Already have an identity</Link>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { flex: 1, justifyContent: "center", backgroundColor: theme.colors.background, paddingHorizontal: theme.spacing.lg },
  form: { width: "100%", maxWidth: 420, alignSelf: "center" },
  kicker: { color: theme.colors.accent, fontSize: 12, fontWeight: "700", letterSpacing: 3, textAlign: "center" },
  title: { color: theme.colors.text, fontSize: 30, lineHeight: 36, fontWeight: "700", textAlign: "center", marginVertical: 24 },
  input: { height: 52, borderRadius: 12, borderWidth: 1, borderColor: "#343844", backgroundColor: theme.colors.surface, color: theme.colors.text, paddingHorizontal: 16, marginBottom: 12 },
  error: { color: "#FF8A8A", marginBottom: 12, textAlign: "center" },
  button: { height: 52, borderRadius: 12, backgroundColor: theme.colors.accent, alignItems: "center", justifyContent: "center", marginTop: 4 },
  buttonText: { color: "#090A0F", fontSize: 16, fontWeight: "700" },
  link: { color: theme.colors.muted, textAlign: "center", marginTop: 20 },
}));
