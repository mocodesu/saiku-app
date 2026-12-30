import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireUser } from "./lib/authz";
import { fail } from "./lib/errors";
import { award } from "./lib/ledger";
import { consume } from "./lib/ratelimit";

type VoteTarget =
  | {
      kind: "post";
      authorId: any;
      score: number;
      unlockCount: number;
      isLocked: boolean;
    }
  | { kind: "comment"; authorId: any; score: number; postId: any };

async function canSeeTarget(
  ctx: any,
  userId: any,
  targetType: "post" | "comment",
  targetId: string,
): Promise<{ authorId: any; score: number; postId?: any } | null> {
  if (targetType === "post") {
    const post = await ctx.db.get(targetId);
    if (!post || post.status !== "published") return null;
    if (post.authorId === userId)
      return { authorId: post.authorId, score: post.voteScore };
    if (post.visibility === "public" && !post.isLocked) {
      return { authorId: post.authorId, score: post.voteScore };
    }
    if (post.communityId) {
      const m = await ctx.db
        .query("communityMembers")
        .withIndex("by_community_user", (q: any) =>
          q.eq("communityId", post.communityId).eq("userId", userId),
        )
        .unique();
      if (m && m.status === "active")
        return { authorId: post.authorId, score: post.voteScore };
    }
    if (post.isLocked) {
      const u = await ctx.db
        .query("unlocks")
        .withIndex("by_user_post", (q: any) =>
          q.eq("userId", userId).eq("postId", targetId),
        )
        .unique();
      if (u) return { authorId: post.authorId, score: post.voteScore };
    }
    return null;
  }

  const comment = await ctx.db.get(targetId);
  if (!comment || comment.status !== "published") return null;
  if (comment.authorId === userId)
    return { authorId: comment.authorId, score: comment.voteScore };
  const parent = await ctx.db.get(comment.postId);
  if (!parent || parent.status !== "published") return null;
  if (!(await canSeeTarget(ctx, userId, "post", comment.postId))) return null;
  return {
    authorId: comment.authorId,
    score: comment.voteScore,
    postId: comment.postId,
  };
}

export const cast = mutation({
  args: {
    targetType: v.union(v.literal("post"), v.literal("comment")),
    targetId: v.string(),
    value: v.union(v.literal(1), v.literal(-1), v.literal(0)),
  },
  returns: v.object({ score: v.number(), weight: v.number() }),
  handler: async (ctx, args): Promise<{ score: number; weight: number }> => {
    const { user } = await requireUser(ctx);
    const economy: any =
      (
        await ctx.db
          .query("config")
          .withIndex("by_key", (q) => q.eq("key", "economy"))
          .unique()
      )?.value ?? {};
    const limits: any =
      (
        await ctx.db
          .query("config")
          .withIndex("by_key", (q) => q.eq("key", "limits"))
          .unique()
      )?.value ?? {};

    await consume(
      ctx,
      `vote:${user._id}`,
      limits.votesPerDay ?? 200,
      24 * 3600_000,
    );

    const target = await canSeeTarget(
      ctx,
      user._id,
      args.targetType,
      args.targetId,
    );
    if (!target) fail("FORBIDDEN", "Cannot see or vote on this content.");
    if (target.authorId === user._id)
      fail("OWN_POST", "Cannot vote on your own content.");

    const now = Date.now();
    const voteWeightDelayHours: number = economy.voteWeightDelayHours ?? 24;
    const ageHours = (now - user.createdAt) / 3600_000;
    const weight = ageHours < voteWeightDelayHours ? 0 : 1;

    const existing = await ctx.db
      .query("votes")
      .withIndex("by_user_target", (q) =>
        q
          .eq("userId", user._id)
          .eq("targetType", args.targetType)
          .eq("targetId", args.targetId),
      )
      .unique();

    const priorValue = existing?.value ?? 0;
    if (priorValue === args.value) {
      return { score: target.score, weight };
    }

    if (args.value === 0) {
      if (existing) await ctx.db.delete(existing._id);
    } else if (existing) {
      await ctx.db.patch(existing._id, { value: args.value, updatedAt: now });
    } else {
      await ctx.db.insert("votes", {
        userId: user._id,
        targetType: args.targetType,
        targetId: args.targetId,
        value: args.value,
        createdAt: now,
        updatedAt: now,
      });
    }

    const delta = (args.value - priorValue) * weight;
    const newScore = target.score + delta;
    if (args.targetType === "post") {
      await ctx.db.patch(args.targetId as any, { voteScore: newScore });
    } else {
      await ctx.db.patch(args.targetId as any, { voteScore: newScore });
    }

    // Upvote-received reward: only when transitioning to upvote, only for posts,
    // only when weight = 1, and capped per post.
    if (
      args.targetType === "post" &&
      args.value === 1 &&
      priorValue !== 1 &&
      weight === 1
    ) {
      const cap: number = economy.upvotePerPostCap ?? 20;
      const existingAwards = await ctx.db
        .query("ledgerTransactions")
        .withIndex("by_ref", (q) =>
          q.eq("refType", "upvote").eq("refId", args.targetId),
        )
        .take(cap);
      if (existingAwards.length < cap) {
        await award(ctx, {
          userId: target.authorId,
          amount: economy.upvoteReceivedReward ?? 1,
          idempotencyKey: `upvote:${args.targetId}:${user._id}`,
          refType: "upvote",
          refId: args.targetId,
          memo: "upvote received",
        });
      }
    }

    if (weight === 0) {
      await ctx.db.insert("securityEvents", {
        userId: user._id,
        type: "sybilSignal",
        severity: "info",
        metadata: {
          reason: "voteWeightZero",
          targetType: args.targetType,
          accountAgeHours: ageHours,
        },
        createdAt: now,
      });
    }

    return { score: newScore, weight };
  },
});

export const myVotes = query({
  args: {
    targetType: v.union(v.literal("post"), v.literal("comment")),
    targetIds: v.array(v.string()),
  },
  returns: v.record(v.string(), v.union(v.literal(1), v.literal(-1))),
  handler: async (ctx, { targetType, targetIds }) => {
    const { user } = await requireUser(ctx);
    const out: Record<string, 1 | -1> = {};
    for (const tid of targetIds) {
      const v0 = await ctx.db
        .query("votes")
        .withIndex("by_user_target", (q) =>
          q
            .eq("userId", user._id)
            .eq("targetType", targetType)
            .eq("targetId", tid),
        )
        .unique();
      if (v0) out[tid] = v0.value;
    }
    return out;
  },
});
