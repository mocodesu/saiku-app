import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";

const WARNING_DAYS = 30;
const DELETE_AFTER_FINAL_DAYS = 30;

export const findDue = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, { now }) => {
    const rows = await ctx.db
      .query("users")
      .withIndex("by_nextInactivityAt", (q) => q.lte("nextInactivityAt", now))
      .take(200);
    return rows
      .filter((u) => u.status !== "deleted" && u.status !== "pendingDeletion")
      .map((u) => ({
        userId: u._id,
        email: u.email,
        handle: u.handle,
        stage: u.inactivityStage,
        lastActiveAt: u.lastActiveAt,
      }));
  },
});

export const advanceStage = internalMutation({
  args: {
    userId: v.id("users"),
    stage: v.number(),
    sentAt: v.number(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    providerId: v.optional(v.string()),
    emailHash: v.string(),
  },
  handler: async (ctx, a) => {
    const u = await ctx.db.get(a.userId);
    if (!u) return;
    const now = Date.now();
    const nextStage = a.stage + 1;
    if (a.stage >= 3) {
      await ctx.db.patch(a.userId, {
        status: "pendingDeletion",
        inactivityStage: 3,
      });
      const existing = await ctx.db
        .query("deletionRequests")
        .withIndex("by_user", (q) => q.eq("userId", a.userId))
        .unique();
      if (!existing) {
        await ctx.db.insert("deletionRequests", {
          userId: a.userId,
          requestedAt: now,
          reason: "inactivity",
          executeAt: now + 7 * 24 * 3600 * 1000,
          status: "pending",
        });
      }
    } else {
      const statuses = ["active", "warned1", "warned2", "warned3"] as const;
      await ctx.db.patch(a.userId, {
        status: statuses[nextStage] ?? "warned3",
        inactivityStage: nextStage,
        nextInactivityAt: now + WARNING_DAYS * 24 * 3600 * 1000,
      });
    }
    await ctx.db.insert("inactivityWarnings", {
      userId: a.userId,
      stage: a.stage,
      sentAt: a.sentAt,
      emailHash: a.emailHash,
      deliveryStatus: a.status,
      providerId: a.providerId,
    });
  },
});

export const dueDeletions = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, { now }) =>
    await ctx.db
      .query("deletionRequests")
      .withIndex("by_status_executeAt", (q) =>
        q.eq("status", "pending").lte("executeAt", now),
      )
      .take(50),
});

/** Crypto-shred + anonymize. Content becomes permanently unreadable. */
export const executeDeletion = internalMutation({
  args: { userId: v.id("users"), requestId: v.id("deletionRequests") },
  handler: async (ctx, a) => {
    const now = Date.now();
    const user = await ctx.db.get(a.userId);
    if (!user) return;

    // 1. shred all key material
    await ctx.db.patch(a.userId, {
      publicKey: undefined,
      wrappedMasterKey: undefined,
      wrappedPrivateKey: undefined,
      kdfParams: undefined,
      email: `deleted+${a.userId}@vault.invalid`,
      emailVerified: false,
      passwordHash: "!deleted",
      handle: `deleted-${a.userId.slice(-8)}`,
      status: "deleted",
      deletedAt: now,
    });

    const devices = await ctx.db
      .query("devices")
      .withIndex("by_user", (q) => q.eq("userId", a.userId))
      .collect();
    for (const d of devices)
      await ctx.db.patch(d._id, { wrappedMasterKey: "", revokedAt: now });

    const rec = await ctx.db
      .query("recoveryBundles")
      .withIndex("by_user", (q) => q.eq("userId", a.userId))
      .unique();
    if (rec) await ctx.db.delete(rec._id);

    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_user", (q) => q.eq("userId", a.userId))
      .collect();
    for (const s of sessions)
      if (!s.revokedAt)
        await ctx.db.patch(s._id, { revokedAt: now, revokeReason: "deletion" });

    // 2. shred envelopes addressed to this user
    const envs = await ctx.db
      .query("keyEnvelopes")
      .withIndex("by_recipient", (q) =>
        q.eq("recipientType", "user").eq("recipientId", a.userId),
      )
      .collect();
    for (const e of envs) await ctx.db.delete(e._id);

    // 3. soft-delete authored content (ciphertext remains but is undecryptable)
    const posts = await ctx.db
      .query("posts")
      .withIndex("by_author_createdAt", (q) => q.eq("authorId", a.userId))
      .collect();
    for (const p of posts)
      await ctx.db.patch(p._id, { status: "deleted", deletedAt: now });

    // 4. close the request (ledger entries retained — pseudonymous)
    await ctx.db.patch(a.requestId, {
      status: "executed",
      executedAt: now,
      cryptoShreddedAt: now,
    });
  },
});
