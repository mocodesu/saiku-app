import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { getRandomBytes } from "expo-crypto";
import { fromB64, toB64 } from "./b64";

export function newKeypair() {
  const priv = getRandomBytes(32);
  const pub = x25519.getPublicKey(priv);
  return { priv, pub, pubB64: toB64(pub) };
}

/** ECDH → HKDF-SHA256 → 32-byte AES key */
export function sharedKey(myPriv: Uint8Array, theirPubB64: string): Uint8Array {
  const shared = x25519.getSharedSecret(myPriv, fromB64(theirPubB64));
  return hkdf(
    sha256,
    shared,
    undefined,
    new TextEncoder().encode("vault.envelope.v1"),
    32,
  );
}
