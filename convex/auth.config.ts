export default {
  providers: [
    {
      type: "customJwt",
      applicationID: process.env.JWT_AUDIENCE!,
      issuer: process.env.JWT_ISSUER!,
      // Keep the public key set inline; Convex expects a JWKS URL.
      jwks: `data:text/plain;charset=utf-8;base64,${btoa(process.env.JWKS!)}`,
      algorithm: "RS256",
    },
  ],
};
