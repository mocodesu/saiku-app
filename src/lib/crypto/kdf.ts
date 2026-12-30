import { argon2id } from "@noble/hashes/argon2.js";
import { getRandomBytes } from "expo-crypto";
import { fromB64, toB64 } from "./b64";

export type KdfParams = {
  algo: "argon2id-v1";
  salt: string;
  memKiB: number;
  iterations: number;
  parallelism: number;
};

export const DEFAULT_KDF = {
  memKiB: 65536,
  iterations: 3,
  parallelism: 1,
} as const;

export function newKdfParams(): KdfParams {
  return {
    algo: "argon2id-v1",
    salt: toB64(getRandomBytes(16)),
    ...DEFAULT_KDF,
  };
}

export function deriveKek(passphrase: string, p: KdfParams): Uint8Array {
  return argon2id(new TextEncoder().encode(passphrase), fromB64(p.salt), {
    m: p.memKiB,
    t: p.iterations,
    p: p.parallelism,
    dkLen: 32,
  });
}
