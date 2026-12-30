import { useMemo, useState } from "react";
import { Redirect, useLocalSearchParams, router } from "expo-router";
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from "react-native";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { StyleSheet } from "react-native-unistyles";
import { VaultNavigation } from "@/components/vault-navigation";
import { useAuth } from "@/features/auth/auth-provider";
import { decryptPublicPost, decryptPublicComment, encryptPublicComment, makeRequestId } from "@/features/posts/crypto";
import { containsExternalLink } from "@/lib/content-policy";

export default function PostDetailScreen() {
  const params = useLocalSearchParams<{ postId: string }>();
  const postId = typeof params.postId === "string" ? params.postId as Id<"posts"> : null;
  const { isLoading, isAuthenticated } = useAuth();
  const post = useQuery(api.posts.get, isAuthenticated && postId ? { postId } : "skip");
  const comments = useQuery(api.comments.listByPost, isAuthenticated && postId && post && !post.locked ? { postId, limit: 50 } : "skip");
  const author = useQuery(api.users.getPublicProfile, isAuthenticated && post ? { userId: post.authorId } : "skip");
  const castVote = useMutation(api.votes.cast);
  const createComment = useMutation(api.comments.create);
  const [commentText, setCommentText] = useState("");
  const [replyTo, setReplyTo] = useState<Id<"comments"> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [voteBusy, setVoteBusy] = useState(false);
  const myVotes = useQuery(
    api.votes.myVotes,
    comments?.length ? { targetType: "comment", targetIds: comments.map((comment) => comment._id) } : "skip",
  );

  const content = useMemo(() => {
    if (!post || post.locked || post.visibility !== "public") return null;
    try {
      return decryptPublicPost(post);
    } catch {
      return null;
    }
  }, [post]);

  if (isLoading) return <View style={styles.center}><ActivityIndicator color="#C6A15B" /></View>;
  if (!isAuthenticated) return <Redirect href="/sign-in" />;
  if (!postId) return <Text style={styles.error}>Post not found.</Text>;
  if (post === undefined) {
    return <View style={styles.center}><ActivityIndicator color="#C6A15B" /></View>;
  }

  const submitComment = async () => {
    if (submitting || !postId) return;
    const body = commentText.trim();
    if (!body) return;
    if (body.length > 2000) {
      Alert.alert("Comment too long", "Comments must be 2,000 characters or fewer.");
      return;
    }
    if (containsExternalLink(body)) {
      Alert.alert("Links unavailable", "External links are not available in Vault yet.");
      return;
    }
    setSubmitting(true);
    const requestId = makeRequestId();
    const aad = `comment:${requestId}`;
    const encrypted = encryptPublicComment(body, aad);
    try {
      await createComment({
        postId,
        parentId: replyTo ?? undefined,
        bodyCipher: encrypted.ciphertext,
        bodyNonce: encrypted.nonce,
        algo: encrypted.algo,
        aad,
      });
      setCommentText("");
      setReplyTo(null);
    } catch (error) {
      Alert.alert("Comment not saved", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const voteOnPost = async (value: 1 | -1) => {
    if (!postId || voteBusy) return;
    setVoteBusy(true);
    try {
      await castVote({ targetType: "post", targetId: postId, value });
    } catch (error) {
      Alert.alert("Vote not saved", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setVoteBusy(false);
    }
  };

  if (post.locked) {
    return (
      <View style={styles.page}>
        <View style={styles.locked}>
          <Text style={styles.heading}>Protected post</Text>
          <Text style={styles.muted}>Unlock this post to read or comment.</Text>
        </View>
        <VaultNavigation />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.page}>
      <FlatList
        data={comments ?? []}
        keyExtractor={(comment) => comment._id}
        ListHeaderComponent={
          <View style={styles.post}>
            <Pressable onPress={() => router.back()}><Text style={styles.back}>‹ Back</Text></Pressable>
            <View style={styles.authorRow}>
              <Text style={styles.avatar}>{author?.handle.slice(0, 1).toUpperCase() ?? "?"}</Text>
              <View>
                <Text style={styles.handle}>{author ? `@${author.handle}` : "Anonymous"}</Text>
                <Text style={styles.muted}>{post.kind}</Text>
              </View>
            </View>
            {content ? (
              <>
                {content.title ? <Text style={styles.title}>{content.title}</Text> : null}
                <Text style={styles.body}>{content.body}</Text>
              </>
            ) : (
              <Text style={styles.error}>This post could not be decrypted on this device.</Text>
            )}
            <View style={styles.postActions}>
              <Pressable disabled={voteBusy} onPress={() => void voteOnPost(1)}><Text style={styles.action}>▲</Text></Pressable>
              <Text style={styles.muted}>{post.voteScore}</Text>
              <Pressable disabled={voteBusy} onPress={() => void voteOnPost(-1)}><Text style={styles.action}>▼</Text></Pressable>
              <Text style={styles.muted}>{post.commentCount} comments</Text>
            </View>
            <Text style={styles.sectionTitle}>Discussion</Text>
          </View>
        }
        ListEmptyComponent={<Text style={styles.empty}>{comments === undefined ? "Loading discussion…" : "No comments yet. Start the discussion."}</Text>}
        renderItem={({ item }) => {
          let body = "Comment could not be decrypted.";
          try {
            body = decryptPublicComment(item);
          } catch {
            // Keep malformed ciphertext from breaking the discussion list.
          }
          const vote = myVotes?.[item._id] ?? null;
          return (
            <View style={[styles.comment, item.parentId ? styles.reply : null]}>
              <Text style={styles.handle}>@{item.authorHandle}</Text>
              <Text style={styles.commentBody}>{body}</Text>
              <View style={styles.commentActions}>
                <Pressable onPress={() => setReplyTo(item._id)}><Text style={styles.action}>Reply</Text></Pressable>
                <Pressable onPress={() => void castVote({ targetType: "comment", targetId: item._id, value: vote === 1 ? 0 : 1 }).catch((error) => Alert.alert("Vote not saved", error instanceof Error ? error.message : "Please try again."))}>
                  <Text style={vote === 1 ? styles.selectedAction : styles.action}>▲ {item.voteScore}</Text>
                </Pressable>
                <Pressable onPress={() => void castVote({ targetType: "comment", targetId: item._id, value: vote === -1 ? 0 : -1 }).catch((error) => Alert.alert("Vote not saved", error instanceof Error ? error.message : "Please try again."))}>
                  <Text style={vote === -1 ? styles.selectedAction : styles.action}>▼</Text>
                </Pressable>
              </View>
            </View>
          );
        }}
        contentContainerStyle={styles.list}
      />
      <View style={styles.composer}>
        {replyTo ? (
          <Pressable onPress={() => setReplyTo(null)}><Text style={styles.replying}>Replying · cancel</Text></Pressable>
        ) : null}
        <View style={styles.composerRow}>
          <TextInput maxLength={2000} multiline onChangeText={setCommentText} placeholder={replyTo ? "Write a reply…" : "Add a comment…"} placeholderTextColor="#7D8090" style={styles.input} value={commentText} />
          <Pressable disabled={submitting || !commentText.trim()} onPress={() => void submitComment()} style={styles.send}>
            {submitting ? <ActivityIndicator color="#090A0F" /> : <Text style={styles.sendText}>Send</Text>}
          </Pressable>
        </View>
      </View>
      <VaultNavigation />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create((theme) => ({
  page: { flex: 1, backgroundColor: theme.colors.background },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.background },
  post: { padding: 18, paddingTop: 12 },
  back: { color: theme.colors.accent, fontSize: 15, marginBottom: 18 },
  authorRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 18 },
  avatar: { color: theme.colors.accent, width: 38, height: 38, borderRadius: 19, textAlign: "center", textAlignVertical: "center", backgroundColor: "#343844", overflow: "hidden", fontWeight: "700", fontSize: 17 },
  handle: { color: theme.colors.text, fontWeight: "700", fontSize: 14 },
  muted: { color: theme.colors.muted, fontSize: 12 },
  title: { color: theme.colors.text, fontSize: 22, lineHeight: 28, fontWeight: "700", marginBottom: 10 },
  body: { color: "#D7D8DD", fontSize: 16, lineHeight: 24 },
  postActions: { flexDirection: "row", alignItems: "center", gap: 16, borderBottomWidth: 1, borderBottomColor: "#272A34", paddingVertical: 16, marginTop: 10 },
  action: { color: theme.colors.muted, fontSize: 13, fontWeight: "600" },
  selectedAction: { color: theme.colors.accent, fontSize: 13, fontWeight: "700" },
  sectionTitle: { color: theme.colors.text, fontSize: 18, fontWeight: "700", marginTop: 20, marginBottom: 6 },
  list: { paddingBottom: 10 },
  empty: { color: theme.colors.muted, paddingHorizontal: 18, paddingVertical: 20 },
  comment: { borderBottomWidth: 1, borderBottomColor: "#20232D", padding: 16, paddingLeft: 18 },
  reply: { marginLeft: 22, borderLeftWidth: 2, borderLeftColor: "#343844" },
  commentBody: { color: "#D7D8DD", fontSize: 14, lineHeight: 20, marginTop: 6 },
  commentActions: { flexDirection: "row", alignItems: "center", gap: 18, marginTop: 10 },
  composer: { borderTopWidth: 1, borderTopColor: "#272A34", padding: 12 },
  replying: { color: theme.colors.accent, fontSize: 12, marginBottom: 8 },
  composerRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: { flex: 1, maxHeight: 100, color: theme.colors.text, backgroundColor: theme.colors.surface, borderRadius: 12, borderWidth: 1, borderColor: "#343844", paddingHorizontal: 12, paddingVertical: 10 },
  send: { minWidth: 56, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accent },
  sendText: { color: "#090A0F", fontWeight: "700" },
  locked: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  heading: { color: theme.colors.text, fontSize: 22, fontWeight: "700" },
  error: { color: "#FF8A8A", padding: 20, textAlign: "center" },
}));
