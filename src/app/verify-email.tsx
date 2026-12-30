import { useState } from "react";
import { router } from "expo-router";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { convex } from "@/providers/convex-provider";
import { api } from "@/convex/_generated/api";

export default function VerifyEmailScreen() {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const result = await convex.action(api.auth.verifyEmail, { token: token.trim() });
      if (!result.ok) {
        setError("This verification token is invalid or expired.");
        return;
      }
      router.replace("/");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.kicker}>EMAIL VERIFICATION</Text>
      <Text style={styles.title}>Verify your account</Text>
      <TextInput autoCapitalize="none" onChangeText={setToken} placeholder="Verification token" placeholderTextColor="#7D8090" style={styles.input} value={token} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable disabled={submitting} onPress={() => void submit()} style={styles.button}>
        {submitting ? <ActivityIndicator color="#090A0F" /> : <Text style={styles.buttonText}>Verify email</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { flex: 1, justifyContent: "center", backgroundColor: theme.colors.background, paddingHorizontal: theme.spacing.lg },
  kicker: { color: theme.colors.accent, fontSize: 12, fontWeight: "700", letterSpacing: 3, textAlign: "center" },
  title: { color: theme.colors.text, fontSize: 30, lineHeight: 36, fontWeight: "700", textAlign: "center", marginVertical: 24 },
  input: { height: 52, borderRadius: 12, borderWidth: 1, borderColor: "#343844", backgroundColor: theme.colors.surface, color: theme.colors.text, paddingHorizontal: 16, marginBottom: 12 },
  error: { color: "#FF8A8A", marginBottom: 12, textAlign: "center" },
  button: { height: 52, borderRadius: 12, backgroundColor: theme.colors.accent, alignItems: "center", justifyContent: "center", marginTop: 4 },
  buttonText: { color: "#090A0F", fontSize: 16, fontWeight: "700" },
}));
