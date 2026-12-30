import { FeedScreen } from "@/features/feed/feed-screen";
import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { useAuth } from "@/features/auth/auth-provider";
import { StyleSheet } from "react-native-unistyles";
import { FeedErrorBoundary } from "@/features/feed/feed-error-boundary";
import type { ErrorBoundaryProps } from "expo-router";

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <FeedErrorBoundary {...props} />;
}

export default function ExploreScreen() {
  const { isLoading, isAuthenticated } = useAuth();
  if (isLoading) return <View style={styles.loading}><ActivityIndicator color="#C6A15B" /></View>;
  if (!isAuthenticated) return <Redirect href="/sign-in" />;
  return <FeedScreen sort="trending" title="Explore" />;
}

const styles = StyleSheet.create((theme) => ({
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.background },
}));
