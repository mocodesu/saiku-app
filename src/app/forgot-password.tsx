import { useState } from "react";
import { Link } from "expo-router";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { convex } from "@/providers/convex-provider";
import { api } from "@/convex/_generated/api";

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setSubmitting(true);
    setMessage(null);
    try {
      await convex.action(api.auth.requestPasswordReset, { email: email.trim() });
      setMessage("If that account exists, a reset token was sent.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.kicker}>ACCOUNT RECOVERY</Text>
      <Text style={styles.title}>Request a password reset</Text>
      <TextInput autoCapitalize="none" autoComplete="email" keyboardType="email-address" onChangeText={setEmail} placeholder="Email" placeholderTextColor="#7D8090" style={styles.input} value={email} />
      {message ? <Text style={styles.message}>{message}</Text> : null}
      <Pressable disabled={submitting} onPress={() => void submit()} style={styles.button}>
        {submitting ? <ActivityIndicator color="#090A0F" /> : <Text style={styles.buttonText}>Send reset token</Text>}
      </Pressable>
      <Link href="/reset-password" style={styles.link}>I already have a reset token</Link>
      <Link href="/sign-in" style={styles.link}>Back to sign in</Link>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { flex: 1, justifyContent: "center", backgroundColor: theme.colors.background, paddingHorizontal: theme.spacing.lg },
  kicker: { color: theme.colors.accent, fontSize: 12, fontWeight: "700", letterSpacing: 3, textAlign: "center" },
  title: { color: theme.colors.text, fontSize: 30, lineHeight: 36, fontWeight: "700", textAlign: "center", marginVertical: 24 },
  input: { height: 52, borderRadius: 12, borderWidth: 1, borderColor: "#343844", backgroundColor: theme.colors.surface, color: theme.colors.text, paddingHorizontal: 16, marginBottom: 12 },
  message: { color: theme.colors.muted, textAlign: "center", marginBottom: 12 },
  button: { height: 52, borderRadius: 12, backgroundColor: theme.colors.accent, alignItems: "center", justifyContent: "center", marginTop: 4 },
  buttonText: { color: "#090A0F", fontSize: 16, fontWeight: "700" },
  link: { color: theme.colors.muted, textAlign: "center", marginTop: 20 },
}));
