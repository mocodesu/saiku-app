import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useAuth } from "@/features/auth/auth-provider";
import { FeedScreen } from "@/features/feed/feed-screen";
import { FeedErrorBoundary } from "@/features/feed/feed-error-boundary";
import type { ErrorBoundaryProps } from "expo-router";

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <FeedErrorBoundary {...props} />;
}

export default function Index() {
  const { isLoading, isAuthenticated } = useAuth();

  if (isLoading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator color="#C6A15B" />
      </View>
    );
  }

  if (!isAuthenticated) {
    return <Redirect href="/sign-in" />;
  }

  return <FeedScreen sort="latest" />;
}

const styles = StyleSheet.create((theme) => ({
  container: { flex: 1, backgroundColor: theme.colors.background },
}));
