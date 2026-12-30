import { getRandomBytes } from "expo-crypto";
import { decrypt, encrypt } from "@/lib/crypto/aead";
import { toB64 } from "@/lib/crypto/b64";
import { unwrapWith, wrapWith } from "@/lib/crypto/envelopes";
import { publicReadKey } from "@/lib/crypto/keys";

export type PublicPostContent = {
  title: string;
  body: string;
};

export function encryptPublicPost(
  content: PublicPostContent,
  aad: string,
) {
  const contentKey = getRandomBytes(32);
  const encrypted = encrypt(contentKey, JSON.stringify(content), aad);
  const envelope = wrapWith(publicReadKey(), contentKey);
  return {
    ...encrypted,
    envelope,
    algo: "aes-256-gcm",
  };
}

export function decryptPublicPost(input: {
  bodyCipher?: string;
  bodyNonce?: string;
  aad?: string;
  envelope?: { wrappedKey: string; algo: string } | null;
}): PublicPostContent {
  if (!input.bodyCipher || !input.bodyNonce || !input.aad || !input.envelope) {
    throw new Error("Post content is unavailable.");
  }
  const key = unwrapWith(publicReadKey(), input.envelope.wrappedKey);
  const plaintext = decrypt(key, input.bodyCipher, input.bodyNonce, input.aad);
  const content: unknown = JSON.parse(plaintext);
  if (
    !content ||
    typeof content !== "object" ||
    !("title" in content) ||
    !("body" in content) ||
    typeof content.title !== "string" ||
    typeof content.body !== "string"
  ) {
    throw new Error("Post content is malformed.");
  }
  return { title: content.title, body: content.body };
}

export function encryptPublicComment(body: string, aad: string) {
  const encrypted = encrypt(publicReadKey(), body, aad);
  return { ...encrypted, algo: "aes-256-gcm" };
}

export function decryptPublicComment(input: {
  bodyCipher: string;
  bodyNonce: string;
  aad: string;
}): string {
  return decrypt(
    publicReadKey(),
    input.bodyCipher,
    input.bodyNonce,
    input.aad,
  );
}

export function makeRequestId(): string {
  return toB64(getRandomBytes(18)).replace(/[+/=]/g, "");
}
