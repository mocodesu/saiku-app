// scripts/setup-jwt.mjs
import { generateKeyPairSync } from "node:crypto";

const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});

const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
const publicJwk = publicKey.export({ format: "jwk" });

const jwks = {
  keys: [{ ...publicJwk, kid: "vault-1", alg: "RS256", use: "sig" }],
};

// Base64-encode the PEM so newlines survive env var transport.
const privateB64 = Buffer.from(privatePem, "utf8").toString("base64");

console.log("JWT_PRIVATE_KEY=" + privateB64);
console.log("JWT_ISSUER=vault");
console.log("JWT_AUDIENCE=vault-app");
console.log("JWKS=" + JSON.stringify(jwks));
