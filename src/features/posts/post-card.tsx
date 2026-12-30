import { startTransition, useMemo, useOptimistic, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import { Link } from "expo-router";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { StyleSheet } from "react-native-unistyles";
import { decryptPublicPost } from "./crypto";
import type { FeedPost } from "./types";

export function PostCard({ post }: { post: FeedPost }) {
  const castVote = useMutation(api.votes.cast);
  const [voteState, setVoteState] = useOptimistic({
    vote: post.myVote,
    score: post.voteScore,
  });
  const [voting, setVoting] = useState(false);
  const content = useMemo(() => {
    if (post.locked || post.visibility !== "public") return null;
    try {
      return decryptPublicPost(post);
    } catch {
      return null;
    }
  }, [post]);

  const updateVote = async (next: 1 | -1) => {
    if (voting) return;
    const value = voteState.vote === next ? 0 : next;
    const optimisticVote = value === 0 ? null : value;
    const optimisticScore = voteState.score + (value - (voteState.vote ?? 0));
    setVoting(true);
    startTransition(async () => {
      setVoteState({ vote: optimisticVote, score: optimisticScore });
      try {
        await castVote({
          targetType: "post",
          targetId: post._id,
          value,
        });
      } catch (error) {
        setVoteState({ vote: post.myVote, score: post.voteScore });
        Alert.alert("Vote not saved", error instanceof Error ? error.message : "Please try again.");
      } finally {
        setVoting(false);
      }
    });
  };

  return (
    <View style={styles.card}>
      <View style={styles.authorRow}>
        <View style={[styles.avatar, { backgroundColor: avatarColor(post.avatarSeed) }]}>
          <Text style={styles.avatarText}>{post.authorHandle.slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={styles.authorInfo}>
          <Text style={styles.handle}>@{post.authorHandle}</Text>
          <Text style={styles.meta}>{post.kind} · {timeAgo(post.createdAt)}</Text>
        </View>
        {post.isLocked ? <Text style={styles.lockedLabel}>LOCKED</Text> : null}
      </View>
      {content ? (
        <View style={styles.content}>
          {content.title ? <Text style={styles.title}>{content.title}</Text> : null}
          <Text style={styles.body}>{content.body}</Text>
        </View>
      ) : (
        <Text style={styles.lockedBody}>
          {post.locked ? `Protected post · ${post.price ?? 0} points to unlock` : "This post cannot be decrypted on this device."}
        </Text>
      )}
      <View style={styles.actions}>
        <View style={styles.voteGroup}>
          <Pressable accessibilityLabel="Upvote" disabled={voting || post.isAuthor} onPress={() => void updateVote(1)} style={voteState.vote === 1 ? styles.selectedAction : styles.action}>
            <Text style={voteState.vote === 1 ? styles.selectedActionText : styles.actionText}>▲</Text>
          </Pressable>
          <Text style={styles.score}>{voteState.score}</Text>
          <Pressable accessibilityLabel="Downvote" disabled={voting || post.isAuthor} onPress={() => void updateVote(-1)} style={voteState.vote === -1 ? styles.selectedAction : styles.action}>
            <Text style={voteState.vote === -1 ? styles.selectedActionText : styles.actionText}>▼</Text>
          </Pressable>
        </View>
        <Link href={{ pathname: "/post/[postId]", params: { postId: post._id } }} style={styles.actionText}>
          {post.commentCount} comments
        </Link>
      </View>
    </View>
  );
}

function avatarColor(seed: string) {
  const colors = ["#75604B", "#4D6260", "#5D5579", "#6B4F5B", "#52627D"];
  const value = seed.split("").reduce((total, character) => total + character.charCodeAt(0), 0);
  return colors[value % colors.length];
}

function timeAgo(timestamp: number) {
  const minutes = Math.max(1, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

const styles = StyleSheet.create((theme) => ({
  card: { backgroundColor: theme.colors.surface, borderRadius: 16, borderWidth: 1, borderColor: "#252936", marginHorizontal: 16, marginBottom: 12, padding: 16 },
  authorRow: { flexDirection: "row", alignItems: "center" },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  avatarText: { color: theme.colors.text, fontSize: 16, fontWeight: "700" },
  authorInfo: { flex: 1, marginLeft: 10 },
  handle: { color: theme.colors.text, fontSize: 14, fontWeight: "700" },
  meta: { color: theme.colors.muted, fontSize: 12, marginTop: 3 },
  lockedLabel: { color: theme.colors.accent, fontSize: 10, fontWeight: "700", letterSpacing: 1 },
  content: { paddingTop: 14 },
  title: { color: theme.colors.text, fontSize: 18, lineHeight: 24, fontWeight: "700", marginBottom: 6 },
  body: { color: "#D7D8DD", fontSize: 15, lineHeight: 22 },
  lockedBody: { color: theme.colors.muted, fontSize: 14, paddingVertical: 18 },
  actions: { flexDirection: "row", alignItems: "center", marginTop: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#272A34" },
  voteGroup: { flexDirection: "row", alignItems: "center", marginRight: 20 },
  action: { padding: 7 },
  selectedAction: { padding: 7 },
  actionText: { color: theme.colors.muted, fontSize: 13, fontWeight: "600" },
  selectedActionText: { color: theme.colors.accent, fontSize: 13, fontWeight: "700" },
  score: { color: theme.colors.text, fontSize: 13, minWidth: 28, textAlign: "center" },
}));
