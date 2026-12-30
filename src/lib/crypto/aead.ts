import { gcm } from "@noble/ciphers/aes.js";
import { getRandomBytes } from "expo-crypto";
import { fromB64, toB64 } from "./b64";

const NONCE_LEN = 12;

export function encrypt(key: Uint8Array, plaintext: string, aad: string) {
  const nonce = getRandomBytes(NONCE_LEN);
  const ct = gcm(key, nonce, new TextEncoder().encode(aad)).encrypt(
    new TextEncoder().encode(plaintext),
  );
  return { ciphertext: toB64(ct), nonce: toB64(nonce) };
}

export function decrypt(
  key: Uint8Array,
  ciphertext: string,
  nonce: string,
  aad: string,
): string {
  const pt = gcm(key, fromB64(nonce), new TextEncoder().encode(aad)).decrypt(
    fromB64(ciphertext),
  );
  return new TextDecoder().decode(pt);
}
