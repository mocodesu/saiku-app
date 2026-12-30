import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { noteActivity, requireUser } from "./lib/authz";
import { fail } from "./lib/errors";

export const getSelf = query({
  args: {},
  returns: v.object({
    _id: v.id("users"),
    handle: v.string(),
    avatarSeed: v.string(),
    email: v.string(),
    emailVerified: v.boolean(),
    pointsBalance: v.number(),
    settings: v.object({
      matureContent: v.boolean(),
      safeSearch: v.boolean(),
      pushEnabled: v.boolean(),
    }),
    keyVersion: v.number(),
    hasKeys: v.boolean(),
    wrappedMasterKey: v.optional(v.string()),
    wrappedPrivateKey: v.optional(v.string()),
    kdfParams: v.optional(v.object({
      algo: v.string(),
      salt: v.string(),
      memKiB: v.number(),
      iterations: v.number(),
      parallelism: v.number(),
    })),
    systemRole: v.union(v.literal("user"), v.literal("security"), v.literal("admin")),
    status: v.union(
      v.literal("active"),
      v.literal("warned1"),
      v.literal("warned2"),
      v.literal("warned3"),
      v.literal("pendingDeletion"),
      v.literal("deleted"),
    ),
    createdAt: v.number(),
  }),
  handler: async (ctx) => {
    const { user } = await requireUser(ctx);
    return {
      _id: user._id,
      handle: user.handle,
      avatarSeed: user.avatarSeed,
      email: user.email,
      emailVerified: user.emailVerified,
      pointsBalance: user.pointsBalance,
      settings: user.settings,
      keyVersion: user.keyVersion,
      hasKeys: !!user.publicKey,
      wrappedMasterKey: user.wrappedMasterKey,
      wrappedPrivateKey: user.wrappedPrivateKey,
      kdfParams: user.kdfParams,
      systemRole: user.systemRole,
      status: user.status,
      createdAt: user.createdAt,
    };
  },
});

export const getPublicProfile = query({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const u = await ctx.db.get(userId);
    if (!u || u.deletedAt) fail("NOT_FOUND");
    return {
      handle: u.handle,
      avatarSeed: u.avatarSeed,
      createdAt: u.createdAt,
    };
  },
});

export const updateSettings = mutation({
  args: {
    matureContent: v.optional(v.boolean()),
    safeSearch: v.optional(v.boolean()),
    pushEnabled: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireUser(ctx);
    await ctx.db.patch(user._id, {
      settings: {
        matureContent: args.matureContent ?? user.settings.matureContent,
        safeSearch: args.safeSearch ?? user.settings.safeSearch,
        pushEnabled: args.pushEnabled ?? user.settings.pushEnabled,
      },
    });
    await noteActivity(ctx, user);
  },
});

/**
 * First-login key bootstrap. Client supplies MK wrapped by the passphrase-derived KEK
 * (never the passphrase itself). Server stores opaque ciphertext only.
 */
export const uploadKeyBundle = mutation({
  args: {
    publicKey: v.string(),
    wrappedMasterKey: v.string(),
    wrappedPrivateKey: v.string(),
    kdfParams: v.object({
      algo: v.string(),
      salt: v.string(),
      memKiB: v.number(),
      iterations: v.number(),
      parallelism: v.number(),
    }),
    wrappedMasterKeyForRecovery: v.string(),
    recoverySalt: v.string(),
    recoveryKdfParams: v.object({
      algo: v.string(),
      memKiB: v.number(),
      iterations: v.number(),
      parallelism: v.number(),
    }),
  },
  handler: async (ctx, args) => {
    const { user } = await requireUser(ctx);
    if (user.publicKey)
      fail("IMMUTABLE", "Key bundle already provisioned; use rotateKeys.");

    await ctx.db.patch(user._id, {
      publicKey: args.publicKey,
      wrappedMasterKey: args.wrappedMasterKey,
      wrappedPrivateKey: args.wrappedPrivateKey,
      kdfParams: args.kdfParams,
    });
    await ctx.db.insert("recoveryBundles", {
      userId: user._id,
      wrappedMasterKey: args.wrappedMasterKeyForRecovery,
      recoverySalt: args.recoverySalt,
      kdfParams: args.recoveryKdfParams,
      keyVersion: user.keyVersion,
      createdAt: Date.now(),
    });
  },
});

export const registerDevice = mutation({
  args: {
    deviceId: v.string(),
    publicKey: v.string(),
    wrappedMasterKey: v.string(),
    platform: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, sessionId } = await requireUser(ctx);
    const existing = await ctx.db
      .query("devices")
      .withIndex("by_deviceId", (q) => q.eq("deviceId", args.deviceId))
      .unique();
    const now = Date.now();
    if (existing) {
      if (existing.userId !== user._id) fail("FORBIDDEN");
      await ctx.db.patch(existing._id, {
        publicKey: args.publicKey,
        wrappedMasterKey: args.wrappedMasterKey,
        platform: args.platform,
        lastSeenAt: now,
        revokedAt: undefined,
      });
    } else {
      await ctx.db.insert("devices", {
        userId: user._id,
        ...args,
        lastSeenAt: now,
      });
    }
    if (sessionId) await ctx.db.patch(sessionId, { deviceId: args.deviceId });
  },
});

export const revokeDevice = mutation({
  args: { deviceId: v.string() },
  handler: async (ctx, { deviceId }) => {
    const { user } = await requireUser(ctx);
    const device = await ctx.db
      .query("devices")
      .withIndex("by_deviceId", (q) => q.eq("deviceId", deviceId))
      .unique();
    if (!device || device.userId !== user._id) fail("NOT_FOUND");
    // crypto-shred: destroy this device's wrapped MK
    await ctx.db.patch(device._id, {
      revokedAt: Date.now(),
      wrappedMasterKey: "",
    });
    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();
    for (const s of sessions) {
      if (s.deviceId === deviceId && !s.revokedAt) {
        await ctx.db.patch(s._id, {
          revokedAt: Date.now(),
          revokeReason: "device_revoked",
        });
      }
    }
  },
});
