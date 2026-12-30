import { usePaginatedQuery } from "convex/react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { Link } from "expo-router";
import { api } from "@/convex/_generated/api";
import { StyleSheet } from "react-native-unistyles";
import { VaultNavigation } from "@/components/vault-navigation";
import { PostCard } from "@/features/posts/post-card";
import type { FeedPost } from "@/features/posts/types";
import { useAuth } from "@/features/auth/auth-provider";

export function FeedScreen({
  sort,
  title,
}: {
  sort: "latest" | "trending";
  title?: string;
}) {
  const { signOut } = useAuth();
  const { results, status, loadMore } = usePaginatedQuery(
    api.feed.page,
    { sort },
    { initialNumItems: 15 },
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.brand}>VAULT</Text>
          <Text style={styles.heading}>{title ?? (sort === "latest" ? "Latest" : "Trending")}</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={() => void signOut()} style={styles.signOut}>
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      </View>
      <View style={styles.tabs}>
        <Link href="/" style={sort === "latest" ? styles.activeTab : styles.tab}>Latest</Link>
        <Link href="/explore" style={sort === "trending" ? styles.activeTab : styles.tab}>Trending</Link>
      </View>
      {results.length === 0 ? (
        <View style={styles.emptyState}>
          {status === "LoadingFirstPage" ? (
            <ActivityIndicator color="#C6A15B" />
          ) : (
            <Text style={styles.emptyText}>No posts yet. Be the first to share.</Text>
          )}
        </View>
      ) : (
        <FlatList
          style={styles.list}
          contentContainerStyle={styles.listContent}
          data={results as FeedPost[]}
          keyExtractor={(item) => item._id}
          ListFooterComponent={
            <View>
              {status === "LoadingMore" ? <ActivityIndicator color="#C6A15B" style={styles.footer} /> : null}
            </View>
          }
          onEndReached={() => {
            if (status === "CanLoadMore") loadMore(15);
          }}
          onEndReachedThreshold={0.5}
          renderItem={({ item }) => <PostCard post={item} />}
        />
      )}
      <VaultNavigation />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { flex: 1, backgroundColor: theme.colors.background },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 16, paddingHorizontal: 18, paddingBottom: 12 },
  brand: { color: theme.colors.accent, fontSize: 11, fontWeight: "700", letterSpacing: 3 },
  heading: { color: theme.colors.text, fontSize: 28, fontWeight: "700", marginTop: 4 },
  signOut: { borderWidth: 1, borderColor: "#343844", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  signOutText: { color: theme.colors.muted, fontSize: 12, fontWeight: "600" },
  tabs: { flexDirection: "row", gap: 24, paddingHorizontal: 18, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "#272A34" },
  tab: { color: theme.colors.muted, fontSize: 14, paddingBottom: 8 },
  activeTab: { color: theme.colors.accent, fontSize: 14, fontWeight: "700", paddingBottom: 8, borderBottomWidth: 2, borderBottomColor: theme.colors.accent },
  list: { flex: 1 },
  listContent: { paddingTop: 14, paddingBottom: 16 },
  emptyState: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  emptyText: { color: theme.colors.muted, textAlign: "center" },
  footer: { paddingVertical: 20 },
}));
