import { ConvexError } from "convex/values";
import { router, type ErrorBoundaryProps } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useAuth } from "@/features/auth/auth-provider";

export function FeedErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const { signOut } = useAuth();
  const sessionRevoked =
    error instanceof ConvexError &&
    typeof error.data === "object" &&
    error.data !== null &&
    "code" in error.data &&
    error.data.code === "SESSION_REVOKED";

  const recover = async () => {
    if (sessionRevoked) {
      await signOut();
      router.replace("/sign-in");
      return;
    }
    await retry();
  };

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>
        {sessionRevoked ? "Your session has expired" : "Feed unavailable"}
      </Text>
      <Text style={styles.message}>
        {sessionRevoked
          ? "Sign in again to continue."
          : "We couldn't load the feed. Please try again."}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void recover()}
        style={styles.button}
        testID="feed-error-recovery"
      >
        <Text style={styles.buttonText}>
          {sessionRevoked ? "Sign in again" : "Try again"}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    backgroundColor: theme.colors.background,
  },
  heading: {
    color: theme.colors.text,
    fontSize: 22,
    fontWeight: "700",
    textAlign: "center",
  },
  message: {
    color: theme.colors.muted,
    fontSize: 15,
    marginTop: 10,
    textAlign: "center",
  },
  button: {
    backgroundColor: theme.colors.accent,
    borderRadius: 12,
    marginTop: 24,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  buttonText: {
    color: theme.colors.background,
    fontSize: 15,
    fontWeight: "700",
  },
}));
