import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import AppConvexProvider from "@/providers/convex-provider";
import { AuthProvider } from "@/features/auth/auth-provider";
import { StyleSheet } from "react-native-unistyles";
import "@/theme/unistyles";

export default function RootLayout() {
  return (
    <SafeAreaView edges={["top", "right", "bottom", "left"]} style={styles.safeArea}>
      <AppConvexProvider>
        <AuthProvider>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerShown: false }} />
        </AuthProvider>
      </AppConvexProvider>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create((theme) => ({
  safeArea: { flex: 1, backgroundColor: theme.colors.background },
}));
