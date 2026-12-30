import { useState } from "react";
import { Link, router } from "expo-router";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useAuth } from "@/features/auth/auth-provider";

export default function SignInScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await signIn(email.trim(), password);
      router.replace("/");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.form}>
        <Text style={styles.kicker}>VAULT</Text>
        <Text style={styles.title}>Enter anonymously</Text>
        <TextInput
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          onChangeText={setEmail}
          placeholder="Email"
          placeholderTextColor="#7D8090"
          style={styles.input}
          testID="sign-in-email"
          value={email}
        />
        <TextInput
          autoComplete="password"
          onChangeText={setPassword}
          placeholder="Password"
          placeholderTextColor="#7D8090"
          secureTextEntry
          style={styles.input}
          testID="sign-in-password"
          value={password}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable
          accessibilityRole="button"
          disabled={submitting}
          onPress={submit}
          style={styles.button}
          testID="sign-in-submit"
        >
          {submitting ? <ActivityIndicator color="#090A0F" /> : <Text style={styles.buttonText}>Sign in</Text>}
        </Pressable>
        <Link href="/forgot-password" style={styles.link}>Forgot password</Link>
        <Link href="/sign-up" style={styles.link}>Create an anonymous account</Link>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { flex: 1, justifyContent: "center", backgroundColor: theme.colors.background, paddingHorizontal: theme.spacing.lg },
  form: { width: "100%", maxWidth: 420, alignSelf: "center" },
  kicker: { color: theme.colors.accent, fontSize: 12, fontWeight: "700", letterSpacing: 3, textAlign: "center" },
  title: { color: theme.colors.text, fontSize: 32, fontWeight: "700", textAlign: "center", marginVertical: 24 },
  input: { height: 52, borderRadius: 12, borderWidth: 1, borderColor: "#343844", backgroundColor: theme.colors.surface, color: theme.colors.text, paddingHorizontal: 16, marginBottom: 12 },
  error: { color: "#FF8A8A", marginBottom: 12, textAlign: "center" },
  button: { height: 52, borderRadius: 12, backgroundColor: theme.colors.accent, alignItems: "center", justifyContent: "center", marginTop: 4 },
  buttonText: { color: "#090A0F", fontSize: 16, fontWeight: "700" },
  link: { color: theme.colors.muted, textAlign: "center", marginTop: 20 },
}));
