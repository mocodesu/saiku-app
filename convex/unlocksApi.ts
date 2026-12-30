import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireUser } from "./lib/authz";
import { fail } from "./lib/errors";

export const hasUnlocked = query({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const { user } = await requireUser(ctx);
    const u = await ctx.db
      .query("unlocks")
      .withIndex("by_user_post", (q) =>
        q.eq("userId", user._id).eq("postId", postId),
      )
      .unique();
    return { unlocked: !!u, pricePaid: u?.pricePaid ?? null };
  },
});

export const getEnvelope = query({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const { user } = await requireUser(ctx);
    const u = await ctx.db
      .query("unlocks")
      .withIndex("by_user_post", (q) =>
        q.eq("userId", user._id).eq("postId", postId),
      )
      .unique();
    if (!u) fail("FORBIDDEN");
    const env = await ctx.db.get(u.envelopeId);
    if (!env) fail("NOT_FOUND");
    return {
      wrappedKey: env.wrappedKey,
      algo: env.algo,
      keyVersion: env.keyVersion,
    };
  },
});

export const listMine = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { limit }) => {
    const { user } = await requireUser(ctx);
    const rows = await ctx.db
      .query("unlocks")
      .withIndex("by_user_createdAt", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(limit ?? 50);
    return rows.map((r) => ({
      postId: r.postId,
      pricePaid: r.pricePaid,
      createdAt: r.createdAt,
    }));
  },
});
