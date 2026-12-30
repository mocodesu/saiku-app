"use node";

import { argon2id } from "@noble/hashes/argon2.js";
import { ConvexError, v } from "convex/values";
import { SignJWT, importPKCS8 } from "jose";
import { createHash, randomBytes } from "node:crypto";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action } from "./_generated/server";
import { avatarSeed, generateHandle } from "./lib/ids";

// ─── Argon2id (pure JS, no native addon) ─────────────────────────────────────
const ARGON_OPTS = { t: 3, m: 65536, p: 1, dkLen: 32 } as const;

const B64 = {
  to: (u: Uint8Array) => Buffer.from(u).toString("base64"),
  from: (s: string) => new Uint8Array(Buffer.from(s, "base64")),
};

function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = argon2id(new TextEncoder().encode(password), salt, ARGON_OPTS);
  return `$argon2id$v=1$m=${ARGON_OPTS.m},t=${ARGON_OPTS.t},p=${ARGON_OPTS.p}$${B64.to(salt)}$${B64.to(hash)}`;
}

function verifyPassword(password: string, stored: string): boolean {
  try {
    const parts = stored.split("$");
    if (parts.length !== 6 || parts[1] !== "argon2id") return false;
    const salt = B64.from(parts[4]);
    const expected = B64.from(parts[5]);
    const actual = argon2id(
      new TextEncoder().encode(password),
      salt,
      ARGON_OPTS,
    );
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

function payDummyArgon2(): void {
  argon2id(
    new TextEncoder().encode("dummy-timing-pad"),
    new Uint8Array(16).fill(0x42),
    ARGON_OPTS,
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const randToken = () => randomBytes(32).toString("base64url");
const randHandlePart = (n: number) => randomBytes(4).readUInt32BE(0) % n;

async function signAccessToken(
  userId: string,
  sessionId: string,
): Promise<string> {
  const pem = Buffer.from(process.env.JWT_PRIVATE_KEY!, "base64").toString(
    "utf8",
  );
  const key = await importPKCS8(pem, "RS256");
  return await new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: "RS256", kid: "vault-1" })
    .setIssuer(process.env.JWT_ISSUER!)
    .setAudience(process.env.JWT_AUDIENCE!)
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(key);
}

function normalizeEmail(e: string): string {
  return e.trim().toLowerCase();
}

function validatePassword(p: string): string | null {
  if (p.length < 10) return "Password must be at least 10 characters.";
  if (p.length > 200) return "Password too long.";
  if (!/[a-z]/.test(p) || !/[A-Z0-9]/.test(p))
    return "Use a mix of letters and numbers.";
  return null;
}

// ─── Local result types (break TS7022 circular inference) ────────────────────
type AuthUserRow = {
  userId: Id<"users">;
  passwordHash: string;
  status:
    | "active"
    | "warned1"
    | "warned2"
    | "warned3"
    | "pendingDeletion"
    | "deleted";
  failedLoginCount: number;
  lockedUntil: number | null;
  deletedAt: number | null;
};

type SessionRow = {
  _id: Id<"sessions">;
  userId: Id<"users">;
  ipHash?: string;
  deviceId?: string;
  revokedAt?: number;
  expiresAt: number;
};

type CreateUserResult =
  | { ok: true; userId: Id<"users">; sessionId: Id<"sessions"> }
  | { ok: false; reason: "EMAIL_TAKEN" | "HANDLE_TAKEN" };

type AuthResponse = {
  userId: Id<"users">;
  sessionId: Id<"sessions">;
  accessToken: string;
  refreshToken: string;
};

// ─── Actions ─────────────────────────────────────────────────────────────────

export const signUp = action({
  args: {
    email: v.string(),
    password: v.string(),
    deviceId: v.optional(v.string()),
    ipHash: v.optional(v.string()),
  },
  returns: v.object({
    userId: v.id("users"),
    sessionId: v.id("sessions"),
    accessToken: v.string(),
    refreshToken: v.string(),
    handle: v.string(),
  }),
  handler: async (ctx, args): Promise<AuthResponse & { handle: string }> => {
    const email = normalizeEmail(args.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ConvexError({
        code: "INVALID_INPUT",
        message: "Invalid email.",
      });
    }
    const pwErr = validatePassword(args.password);
    if (pwErr) throw new ConvexError({ code: "INVALID_INPUT", message: pwErr });

    const limits: any =
      (await ctx.runQuery(internal.authInternal.getConfig, {
        key: "limits",
      })) ?? {};
    await ctx.runMutation(internal.authInternal.consumeRateLimit, {
      key: `signup:${args.ipHash ?? "unknown"}`,
      limit: limits.signUpPerIpPerHour ?? 5,
      windowMs: 3600_000,
    });

    const passwordHash = hashPassword(args.password);
    const security: any =
      (await ctx.runQuery(internal.authInternal.getConfig, {
        key: "security",
      })) ?? {};
    const sessionTtlMs: number =
      security.refreshTokenTtlMs ?? 30 * 24 * 3600 * 1000;

    const randHex = (bytes: number) => randomBytes(bytes).toString("hex");

    for (let i = 0; i < 5; i++) {
      const handle: string = generateHandle(randHandlePart);
      const refreshToken: string = randToken();
      const result: CreateUserResult = await ctx.runMutation(
        internal.authInternal.createUserWithSession,
        {
          email,
          passwordHash,
          passwordAlgo: "argon2id-noble-v1",
          handle,
          avatarSeed: avatarSeed(randHex),
          tokenHash: sha256(refreshToken),
          sessionTtlMs,
          ipHash: args.ipHash,
          deviceId: args.deviceId,
        },
      );

      if (result.ok) {
        return {
          userId: result.userId,
          sessionId: result.sessionId,
          accessToken: await signAccessToken(result.userId, result.sessionId),
          refreshToken,
          handle,
        };
      }
      if (result.reason === "EMAIL_TAKEN") {
        throw new ConvexError({
          code: "EMAIL_TAKEN",
          message: "Check your email to continue.",
        });
      }
      // HANDLE_TAKEN → retry
    }
    throw new ConvexError({
      code: "INVALID_INPUT",
      message: "Could not allocate a handle.",
    });
  },
});

export const signIn = action({
  args: {
    email: v.string(),
    password: v.string(),
    deviceId: v.optional(v.string()),
    ipHash: v.optional(v.string()),
  },
  returns: v.object({
    userId: v.id("users"),
    sessionId: v.id("sessions"),
    accessToken: v.string(),
    refreshToken: v.string(),
  }),
  handler: async (ctx, args): Promise<AuthResponse> => {
    const email = normalizeEmail(args.email);
    const security: any =
      (await ctx.runQuery(internal.authInternal.getConfig, {
        key: "security",
      })) ?? {};
    const threshold: number = security.lockoutThreshold ?? 3;
    const lockoutMs: number = security.lockoutMs ?? 15 * 60 * 1000;

    const user: AuthUserRow | null = await ctx.runQuery(
      internal.authInternal.getAuthUser,
      { email },
    );

    let verified = false;
    if (!user || user.deletedAt) {
      payDummyArgon2();
    } else {
      verified = verifyPassword(args.password, user.passwordHash);
    }

    if (!user || user.deletedAt) {
      await ctx.runMutation(internal.authInternal.recordAttempt, {
        email,
        success: false,
        reason: "unknownEmail",
        ipHash: args.ipHash,
        deviceId: args.deviceId,
      });
      throw new ConvexError({
        code: "INVALID_INPUT",
        message: "Invalid email or password.",
      });
    }

    if (user.lockedUntil && user.lockedUntil > Date.now()) {
      await ctx.runMutation(internal.authInternal.recordAttempt, {
        email,
        userId: user.userId,
        success: false,
        reason: "locked",
        ipHash: args.ipHash,
        deviceId: args.deviceId,
      });
      throw new ConvexError({
        code: "LOCKED_OUT",
        message: "Account temporarily locked.",
        retryAfterMs: user.lockedUntil - Date.now(),
      });
    }

    if (!verified) {
      // ↓↓↓ FIX: retryAfterMs is optional — the not-locked branch omits it
      const res: { locked: boolean; retryAfterMs?: number } =
        await ctx.runMutation(internal.authInternal.registerFailedLogin, {
          userId: user.userId,
          email,
          threshold,
          lockoutMs,
          ipHash: args.ipHash,
          deviceId: args.deviceId,
        });
      throw new ConvexError({
        code: res.locked ? "LOCKED_OUT" : "INVALID_INPUT",
        message: res.locked
          ? "Too many attempts. Account locked."
          : "Invalid email or password.",
        retryAfterMs: res.retryAfterMs ?? 0,
      });
    }

    const refreshToken: string = randToken();
    const sessionTtlMs: number =
      security.refreshTokenTtlMs ?? 30 * 24 * 3600 * 1000;
    const sessionId: Id<"sessions"> = await ctx.runMutation(
      internal.authInternal.completeLogin,
      {
        userId: user.userId,
        tokenHash: sha256(refreshToken),
        sessionTtlMs,
        ipHash: args.ipHash,
        deviceId: args.deviceId,
      },
    );

    return {
      userId: user.userId,
      sessionId,
      accessToken: await signAccessToken(user.userId, sessionId),
      refreshToken,
    };
  },
});

export const refresh = action({
  args: { refreshToken: v.string() },
  returns: v.object({
    accessToken: v.string(),
    refreshToken: v.string(),
  }),
  handler: async (
    ctx,
    { refreshToken },
  ): Promise<{ accessToken: string; refreshToken: string }> => {
    const session: SessionRow | null = await ctx.runQuery(
      internal.authInternal.getSessionByTokenHash,
      { tokenHash: sha256(refreshToken) },
    );
    if (!session || session.revokedAt || session.expiresAt < Date.now()) {
      throw new ConvexError({ code: "SESSION_REVOKED" });
    }

    const next: string = randToken();
    await ctx.runMutation(internal.authInternal.revokeSession, {
      sessionId: session._id,
      reason: "rotated",
    });

    const security: any =
      (await ctx.runQuery(internal.authInternal.getConfig, {
        key: "security",
      })) ?? {};
    const sessionTtlMs: number =
      security.refreshTokenTtlMs ?? 30 * 24 * 3600 * 1000;

    const newSessionId: Id<"sessions"> = await ctx.runMutation(
      internal.authInternal.completeLogin,
      {
        userId: session.userId,
        tokenHash: sha256(next),
        sessionTtlMs,
        ipHash: session.ipHash,
        deviceId: session.deviceId,
      },
    );

    return {
      accessToken: await signAccessToken(session.userId, newSessionId),
      refreshToken: next,
    };
  },
});

export const signOut = action({
  args: {
    refreshToken: v.string(),
  },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, { refreshToken }): Promise<{ ok: boolean }> => {
    const session: SessionRow | null = await ctx.runQuery(
      internal.authInternal.getSessionByTokenHash,
      { tokenHash: sha256(refreshToken) },
    );
    if (session && !session.revokedAt) {
      await ctx.runMutation(internal.authInternal.revokeSession, {
        sessionId: session._id,
        reason: "user_logout",
      });
    }
    return { ok: true };
  },
});

async function sendAuthEmail(to: string, subject: string, html: string) {
  if (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM) return false;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to, subject, html }),
  });
  return response.ok;
}

export const requestEmailVerification = action({
  args: { email: v.string() },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, { email }): Promise<{ ok: boolean }> => {
    const normalized = normalizeEmail(email);
    const user: AuthUserRow | null = await ctx.runQuery(
      internal.authInternal.getAuthUser,
      { email: normalized },
    );
    if (user && !user.deletedAt) {
      const token = randToken();
      await ctx.runMutation(internal.authInternal.createVerificationToken, {
        userId: user.userId,
        kind: "emailVerify",
        tokenHash: sha256(token),
        expiresAt: Date.now() + 24 * 3600_000,
      });
      await sendAuthEmail(
        normalized,
        "Verify your Vault email",
        `<p>Use this verification token in Vault: <b>${token}</b></p>`,
      );
    }
    return { ok: true };
  },
});

export const verifyEmail = action({
  args: { token: v.string() },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, { token }): Promise<{ ok: boolean }> => {
    const consumed = await ctx.runMutation(
      internal.authInternal.consumeVerificationToken,
      { kind: "emailVerify", tokenHash: sha256(token.trim()) },
    );
    if (!consumed.ok) return { ok: false };
    await ctx.runMutation(internal.authInternal.markEmailVerified, {
      userId: consumed.userId,
    });
    return { ok: true };
  },
});

export const requestPasswordReset = action({
  args: { email: v.string() },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, { email }): Promise<{ ok: boolean }> => {
    const normalized = normalizeEmail(email);
    const user: AuthUserRow | null = await ctx.runQuery(
      internal.authInternal.getAuthUser,
      { email: normalized },
    );
    if (user && !user.deletedAt) {
      const token = randToken();
      await ctx.runMutation(internal.authInternal.createVerificationToken, {
        userId: user.userId,
        kind: "passwordReset",
        tokenHash: sha256(token),
        expiresAt: Date.now() + 60 * 60_000,
      });
      await sendAuthEmail(
        normalized,
        "Reset your Vault password",
        `<p>Use this reset token in Vault: <b>${token}</b></p><p>This token expires in one hour.</p>`,
      );
    }
    return { ok: true };
  },
});

export const resetPassword = action({
  args: { token: v.string(), password: v.string() },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, { token, password }): Promise<{ ok: boolean }> => {
    const pwErr = validatePassword(password);
    if (pwErr) throw new ConvexError({ code: "INVALID_INPUT", message: pwErr });
    const consumed = await ctx.runMutation(
      internal.authInternal.consumeVerificationToken,
      { kind: "passwordReset", tokenHash: sha256(token.trim()) },
    );
    if (!consumed.ok) return { ok: false };
    await ctx.runMutation(internal.authInternal.resetPassword, {
      userId: consumed.userId,
      passwordHash: hashPassword(password),
    });
    return { ok: true };
  },
});
