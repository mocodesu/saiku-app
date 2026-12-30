import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { consume } from "./lib/ratelimit";

export const getAuthUser = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (!user) return null;
    return {
      userId: user._id,
      passwordHash: user.passwordHash,
      status: user.status,
      failedLoginCount: user.failedLoginCount,
      lockedUntil: user.lockedUntil ?? null,
      deletedAt: user.deletedAt ?? null,
      emailVerified: user.emailVerified,
    };
  },
});

export const recordAttempt = internalMutation({
  args: {
    email: v.string(),
    userId: v.optional(v.id("users")),
    success: v.boolean(),
    reason: v.optional(v.string()),
    ipHash: v.optional(v.string()),
    deviceId: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    await ctx.db.insert("authAttempts", { ...a, createdAt: Date.now() });
  },
});

export const registerFailedLogin = internalMutation({
  args: {
    userId: v.id("users"),
    email: v.string(),
    threshold: v.number(),
    lockoutMs: v.number(),
    ipHash: v.optional(v.string()),
    deviceId: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const user = await ctx.db.get(a.userId);
    if (!user) return { locked: false };
    const count = user.failedLoginCount + 1;
    const now = Date.now();
    const locked = count >= a.threshold;
    await ctx.db.patch(a.userId, {
      failedLoginCount: count,
      lockedUntil: locked ? now + a.lockoutMs : undefined,
    });
    await ctx.db.insert("authAttempts", {
      email: a.email,
      userId: a.userId,
      success: false,
      reason: locked ? "locked" : "wrongPassword",
      ipHash: a.ipHash,
      deviceId: a.deviceId,
      createdAt: now,
    });
    if (locked) {
      await ctx.db.insert("securityEvents", {
        userId: a.userId,
        type: "lockout",
        severity: "warn",
        metadata: { attempts: count },
        ipHash: a.ipHash,
        deviceId: a.deviceId,
        createdAt: now,
      });
    }
    return { locked, retryAfterMs: locked ? a.lockoutMs : 0 };
  },
});

export const createUserWithSession = internalMutation({
  args: {
    email: v.string(),
    passwordHash: v.string(),
    passwordAlgo: v.string(),
    handle: v.string(),
    avatarSeed: v.string(),
    tokenHash: v.string(),
    sessionTtlMs: v.number(),
    ipHash: v.optional(v.string()),
    deviceId: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", a.email))
      .unique();
    if (existing) return { ok: false as const, reason: "EMAIL_TAKEN" as const };

    const handleTaken = await ctx.db
      .query("users")
      .withIndex("by_handle", (q) => q.eq("handle", a.handle))
      .unique();
    if (handleTaken)
      return { ok: false as const, reason: "HANDLE_TAKEN" as const };

    const now = Date.now();
    const userId = await ctx.db.insert("users", {
      email: a.email,
      emailVerified: false,
      passwordHash: a.passwordHash,
      passwordAlgo: a.passwordAlgo,
      failedLoginCount: 0,
      status: "active",
      systemRole: "user",
      handle: a.handle,
      avatarSeed: a.avatarSeed,
      keyVersion: 1,
      pointsBalance: 0,
      settings: { matureContent: true, safeSearch: false, pushEnabled: true },
      createdAt: now,
      lastActiveAt: now,
      inactivityStage: 0,
      nextInactivityAt: now + 365 * 24 * 3600 * 1000,
    });

    const sessionId = await ctx.db.insert("sessions", {
      userId,
      tokenHash: a.tokenHash,
      deviceId: a.deviceId,
      ipHash: a.ipHash,
      createdAt: now,
      lastUsedAt: now,
      expiresAt: now + a.sessionTtlMs,
    });

    await ctx.db.insert("authAttempts", {
      email: a.email,
      userId,
      success: true,
      reason: "signup",
      ipHash: a.ipHash,
      deviceId: a.deviceId,
      createdAt: now,
    });

    // genesis grant so the user can immediately test the economy
    await ctx.db.insert("ledgerTransactions", {
      type: "genesis",
      initiatorId: userId,
      memo: "signup grant",
      idempotencyKey: `genesis:${userId}`,
      createdAt: now,
    });
    return { ok: true as const, userId, sessionId };
  },
});

export const completeLogin = internalMutation({
  args: {
    userId: v.id("users"),
    tokenHash: v.string(),
    sessionTtlMs: v.number(),
    ipHash: v.optional(v.string()),
    deviceId: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const now = Date.now();
    await ctx.db.patch(a.userId, {
      failedLoginCount: 0,
      lockedUntil: undefined,
      lastLoginAt: now,
      lastActiveAt: now,
      inactivityStage: 0,
      nextInactivityAt: undefined,
    });
    const sessionId = await ctx.db.insert("sessions", {
      userId: a.userId,
      tokenHash: a.tokenHash,
      deviceId: a.deviceId,
      ipHash: a.ipHash,
      createdAt: now,
      lastUsedAt: now,
      expiresAt: now + a.sessionTtlMs,
    });
    const user = await ctx.db.get(a.userId);
    await ctx.db.insert("authAttempts", {
      email: user?.email ?? "",
      userId: a.userId,
      success: true,
      reason: "login",
      ipHash: a.ipHash,
      deviceId: a.deviceId,
      createdAt: now,
    });
    return sessionId;
  },
});

export const getSessionByTokenHash = internalQuery({
  args: { tokenHash: v.string() },
  handler: async (ctx, { tokenHash }) => {
    return await ctx.db
      .query("sessions")
      .withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash))
      .unique();
  },
});

export const revokeSession = internalMutation({
  args: { sessionId: v.id("sessions"), reason: v.optional(v.string()) },
  handler: async (ctx, a) => {
    await ctx.db.patch(a.sessionId, {
      revokedAt: Date.now(),
      revokeReason: a.reason,
    });
  },
});

export const revokeAllSessions = internalMutation({
  args: {
    userId: v.id("users"),
    exceptSessionId: v.optional(v.id("sessions")),
  },
  handler: async (ctx, a) => {
    const rows = await ctx.db
      .query("sessions")
      .withIndex("by_user", (q) => q.eq("userId", a.userId))
      .collect();
    const now = Date.now();
    for (const s of rows) {
      if (s.revokedAt) continue;
      if (a.exceptSessionId && s._id === a.exceptSessionId) continue;
      await ctx.db.patch(s._id, {
        revokedAt: now,
        revokeReason: "password_change",
      });
    }
  },
});

export const consumeRateLimit = internalMutation({
  args: {
    key: v.string(),
    limit: v.number(),
    windowMs: v.number(),
    blockMs: v.optional(v.number()),
  },
  handler: async (ctx, a) => {
    await consume(ctx, a.key, a.limit, a.windowMs, a.blockMs);
  },
});

export const getConfig = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const row = await ctx.db
      .query("config")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    return row?.value ?? null;
  },
});

export const createVerificationToken = internalMutation({
  args: {
    userId: v.id("users"),
    kind: v.union(v.literal("emailVerify"), v.literal("passwordReset")),
    tokenHash: v.string(),
    expiresAt: v.number(),
  },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, a) => {
    await ctx.db.insert("verificationTokens", {
      userId: a.userId,
      kind: a.kind,
      tokenHash: a.tokenHash,
      expiresAt: a.expiresAt,
      createdAt: Date.now(),
    });
    return { ok: true };
  },
});

export const consumeVerificationToken = internalMutation({
  args: {
    kind: v.union(v.literal("emailVerify"), v.literal("passwordReset")),
    tokenHash: v.string(),
  },
  returns: v.union(
    v.object({ ok: v.literal(true), userId: v.id("users") }),
    v.object({ ok: v.literal(false) }),
  ),
  handler: async (ctx, a) => {
    const token = await ctx.db
      .query("verificationTokens")
      .withIndex("by_tokenHash", (q) => q.eq("tokenHash", a.tokenHash))
      .unique();
    if (
      !token ||
      token.kind !== a.kind ||
      token.usedAt ||
      token.expiresAt < Date.now()
    ) {
      return { ok: false as const };
    }
    await ctx.db.patch(token._id, { usedAt: Date.now() });
    return { ok: true as const, userId: token.userId };
  },
});

export const markEmailVerified = internalMutation({
  args: { userId: v.id("users") },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, { userId }) => {
    await ctx.db.patch(userId, { emailVerified: true });
    return { ok: true };
  },
});

export const resetPassword = internalMutation({
  args: {
    userId: v.id("users"),
    passwordHash: v.string(),
  },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, a) => {
    await ctx.db.patch(a.userId, {
      passwordHash: a.passwordHash,
      passwordAlgo: "argon2id-noble-v1",
      failedLoginCount: 0,
      lockedUntil: undefined,
    });
    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_user", (q) => q.eq("userId", a.userId))
      .collect();
    const now = Date.now();
    for (const session of sessions) {
      if (!session.revokedAt) {
        await ctx.db.patch(session._id, {
          revokedAt: now,
          revokeReason: "password_reset",
        });
      }
    }
    return { ok: true };
  },
});
