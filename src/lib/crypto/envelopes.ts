import { decrypt, encrypt } from "./aead";
import { fromB64, toB64 } from "./b64";
import { newKeypair, sharedKey } from "./x25519";

export type Wrapped = { wrappedKey: string; algo: string };
const ALGO = "x25519-hkdf-aesgcm-v1";

/** Wrap a 32-byte content key to a recipient's X25519 public key. */
export function wrapTo(
  recipientPubB64: string,
  contentKey: Uint8Array,
): Wrapped {
  const ephemeral = newKeypair();
  const key = sharedKey(ephemeral.priv, recipientPubB64);
  const { ciphertext, nonce } = encrypt(
    key,
    toB64(contentKey),
    "vault.envelope",
  );
  return {
    wrappedKey: `${toB64(ephemeral.pub)}.${nonce}.${ciphertext}`,
    algo: ALGO,
  };
}

export function unwrapFrom(myPriv: Uint8Array, wrappedKey: string): Uint8Array {
  const [ephPub, nonce, ct] = wrappedKey.split(".");
  if (!ephPub || !nonce || !ct) throw new Error("malformed envelope");
  const key = sharedKey(myPriv, ephPub);
  return fromB64(decrypt(key, ct, nonce, "vault.envelope"));
}

/** Symmetric wrap (community key → post key). */
export function wrapWith(
  symmetricKey: Uint8Array,
  contentKey: Uint8Array,
): Wrapped {
  const { ciphertext, nonce } = encrypt(
    symmetricKey,
    toB64(contentKey),
    "vault.envelope.sym",
  );
  return { wrappedKey: `${nonce}.${ciphertext}`, algo: "aes-gcm-sym-v1" };
}

export function unwrapWith(
  symmetricKey: Uint8Array,
  wrappedKey: string,
): Uint8Array {
  const [nonce, ct] = wrappedKey.split(".");
  if (!nonce || !ct) throw new Error("malformed envelope");
  return fromB64(decrypt(symmetricKey, ct, nonce, "vault.envelope.sym"));
}
