import { getRandomBytes } from "expo-crypto";
import { decrypt, encrypt } from "./aead";
import { fromB64, toB64 } from "./b64";
import { deriveKek, KdfParams, newKdfParams } from "./kdf";
import { newKeypair } from "./x25519";

export type KeyBundle = {
  masterKey: Uint8Array;
  privateKey: Uint8Array;
  publicKeyB64: string;
};

/** Fresh identity. Called once, on first login, before uploadKeyBundle. */
export function createIdentity() {
  const masterKey = getRandomBytes(32);
  const id = newKeypair();
  const privateKeyEnvelope = encrypt(
    masterKey,
    toB64(id.priv),
    "vault.mk",
  );
  const wrappedPrivateKey = `${privateKeyEnvelope.nonce}.${privateKeyEnvelope.ciphertext}`;
  return { masterKey, ...id, wrappedPrivateKey };
}

export function wrapMasterKeyWithPassphrase(
  masterKey: Uint8Array,
  passphrase: string,
) {
  const kdfParams = newKdfParams();
  const kek = deriveKek(passphrase, kdfParams);
  const { ciphertext, nonce } = encrypt(kek, toB64(masterKey), "vault.mk.kek");
  return { wrappedMasterKey: `${nonce}.${ciphertext}`, kdfParams };
}

export function unwrapMasterKey(
  wrapped: string,
  passphrase: string,
  kdfParams: KdfParams,
) {
  const [nonce, ct] = wrapped.split(".");
  const kek = deriveKek(passphrase, kdfParams);
  return fromB64(decrypt(kek, ct, nonce, "vault.mk.kek"));
}

/** Public-post obfuscation key — NOT E2E (decision #5). */
export function publicReadKey(): Uint8Array {
  // Derived from a constant shipped in the app; server can compute it too.
  return new Uint8Array(32).fill(0x5a); // replace with HKDF(PUBLIC_READ_SEED) in Block 3
}

export function contentAad(
  postId: string,
  authorId: string,
  keyVersion: number,
) {
  return `${postId}|${authorId}|${keyVersion}`;
}
