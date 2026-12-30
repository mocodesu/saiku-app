import { Link } from "expo-router";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

export function VaultNavigation() {
  return (
    <View style={styles.navigation}>
      <Link href="/" style={styles.link}>Home</Link>
      <Link href="/explore" style={styles.link}>Explore</Link>
      <Link href="/create-post" style={styles.create}>
        <Text style={styles.createText}>+</Text>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  navigation: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    borderTopWidth: 1,
    borderTopColor: "#272A34",
    backgroundColor: theme.colors.background,
    paddingVertical: 12,
  },
  link: { color: theme.colors.muted, fontSize: 14, fontWeight: "600" },
  create: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.accent,
  },
  createText: { color: theme.colors.background, fontSize: 27, lineHeight: 30 },
}));
