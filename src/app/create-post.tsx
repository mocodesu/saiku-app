import { useState } from "react";
import { Redirect, router } from "expo-router";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { StyleSheet } from "react-native-unistyles";
import { VaultNavigation } from "@/components/vault-navigation";
import { encryptPublicPost, makeRequestId } from "@/features/posts/crypto";
import type { FeedPost } from "@/features/posts/types";
import { containsExternalLink } from "@/lib/content-policy";
import { useAuth } from "@/features/auth/auth-provider";

const kinds: { value: FeedPost["kind"]; label: string }[] = [
  { value: "confession", label: "Confession" },
  { value: "discussion", label: "Discussion" },
  { value: "gossip", label: "Gossip" },
  { value: "riskyText", label: "Opinion" },
  { value: "lead", label: "Question" },
];

export default function CreatePostScreen() {
  const { isLoading, isAuthenticated } = useAuth();
  const createPost = useMutation(api.posts.create);
  const [kind, setKind] = useState<FeedPost["kind"]>("confession");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [mature, setMature] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (isLoading) return <View style={styles.loading}><ActivityIndicator color="#C6A15B" /></View>;
  if (!isAuthenticated) return <Redirect href="/sign-in" />;

  const submit = async () => {
    if (submitting) return;
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    setError(null);
    if (!cleanBody) {
      setError("Write something before publishing.");
      return;
    }
    if (cleanTitle.length > 140 || cleanBody.length > 5000) {
      setError("Title or post exceeds the allowed length.");
      return;
    }
    if (containsExternalLink(`${cleanTitle}\n${cleanBody}`)) {
      setError("External links are not available in Vault yet.");
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = makeRequestId();
      const aad = `post:${idempotencyKey}`;
      const encrypted = encryptPublicPost({ title: cleanTitle, body: cleanBody }, aad);
      const result = await createPost({
        kind,
        visibility: "public",
        bodyCipher: encrypted.ciphertext,
        bodyNonce: encrypted.nonce,
        algo: encrypted.algo,
        aad,
        matureFlag: mature,
        clientClaimedLinkFree: true,
        envelopes: [{
          recipientType: "public",
          wrappedKey: encrypted.envelope.wrappedKey,
          algo: encrypted.envelope.algo,
          keyVersion: 1,
        }],
        idempotencyKey,
      });
      router.replace({ pathname: "/post/[postId]", params: { postId: result.postId } });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not publish your post.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.container}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.kicker}>NEW POST</Text>
        <Text style={styles.title}>Share anonymously</Text>
        <Text style={styles.disclaimer}>Public posts are encrypted in transit and at rest, but the public-read key is included in the app. This is not end-to-end encryption.</Text>
        <Text style={styles.label}>Post type</Text>
        <View style={styles.kinds}>
          {kinds.map((item) => (
            <Pressable key={item.value} onPress={() => setKind(item.value)} style={kind === item.value ? styles.selectedKind : styles.kind}>
              <Text style={kind === item.value ? styles.selectedKindText : styles.kindText}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput maxLength={140} onChangeText={setTitle} placeholder="Title (optional)" placeholderTextColor="#7D8090" style={styles.input} value={title} />
        <TextInput multiline maxLength={5000} onChangeText={setBody} placeholder="What would you like to share?" placeholderTextColor="#7D8090" style={[styles.input, styles.body]} textAlignVertical="top" value={body} />
        <Pressable onPress={() => setMature((value) => !value)} style={styles.matureOption}>
          <View style={mature ? styles.checkboxOn : styles.checkbox} />
          <Text style={styles.matureText}>Contains mature themes</Text>
        </Pressable>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <Pressable disabled={submitting} onPress={() => void submit()} style={styles.publish}>
          {submitting ? <ActivityIndicator color="#090A0F" /> : <Text style={styles.publishText}>Publish anonymously</Text>}
        </Pressable>
      </ScrollView>
      <VaultNavigation />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create((theme) => ({
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.background },
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 20, paddingTop: 28 },
  kicker: { color: theme.colors.accent, fontSize: 11, fontWeight: "700", letterSpacing: 2 },
  title: { color: theme.colors.text, fontSize: 27, fontWeight: "700", marginTop: 8, marginBottom: 10 },
  disclaimer: { color: theme.colors.muted, fontSize: 12, lineHeight: 18, marginBottom: 22 },
  label: { color: theme.colors.text, fontSize: 14, fontWeight: "600", marginBottom: 10 },
  kinds: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 18 },
  kind: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 18, borderWidth: 1, borderColor: "#343844" },
  selectedKind: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 18, backgroundColor: theme.colors.accent },
  kindText: { color: theme.colors.muted, fontSize: 12 },
  selectedKindText: { color: "#090A0F", fontSize: 12, fontWeight: "700" },
  input: { minHeight: 52, borderRadius: 12, borderWidth: 1, borderColor: "#343844", backgroundColor: theme.colors.surface, color: theme.colors.text, paddingHorizontal: 14, marginBottom: 12, fontSize: 15 },
  body: { minHeight: 180, paddingTop: 14 },
  matureOption: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 8 },
  checkbox: { width: 18, height: 18, borderRadius: 5, borderWidth: 1, borderColor: "#666B78" },
  checkboxOn: { width: 18, height: 18, borderRadius: 5, borderWidth: 5, borderColor: theme.colors.accent, backgroundColor: theme.colors.background },
  matureText: { color: theme.colors.muted, fontSize: 13 },
  error: { color: "#FF8A8A", fontSize: 13, marginTop: 12 },
  publish: { height: 52, borderRadius: 12, backgroundColor: theme.colors.accent, alignItems: "center", justifyContent: "center", marginTop: 18 },
  publishText: { color: "#090A0F", fontSize: 15, fontWeight: "700" },
}));
