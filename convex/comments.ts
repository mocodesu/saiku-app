import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { noteActivity, requireUser } from "./lib/authz";
import { fail } from "./lib/errors";
import { award } from "./lib/ledger";
import { consume } from "./lib/ratelimit";

async function canAccessPost(
  ctx: any,
  userId: any,
  postId: Id<"posts">,
): Promise<boolean> {
  const post = await ctx.db.get(postId);
  if (!post || post.status !== "published") return false;
  if (post.authorId === userId) return true;
  if (post.visibility === "public" && !post.isLocked) return true;
  if (post.communityId) {
    const m = await ctx.db
      .query("communityMembers")
      .withIndex("by_community_user", (q: any) =>
        q.eq("communityId", post.communityId).eq("userId", userId),
      )
      .unique();
    if (m && m.status === "active") return true;
  }
  if (post.isLocked) {
    const u = await ctx.db
      .query("unlocks")
      .withIndex("by_user_post", (q: any) =>
        q.eq("userId", userId).eq("postId", postId),
      )
      .unique();
    if (u) return true;
  }
  return false;
}

export const create = mutation({
  args: {
    postId: v.id("posts"),
    parentId: v.optional(v.id("comments")),
    bodyCipher: v.string(),
    bodyNonce: v.string(),
    algo: v.string(),
    aad: v.string(),
  },
  returns: v.object({ commentId: v.id("comments") }),
  handler: async (ctx, args): Promise<{ commentId: Id<"comments"> }> => {
    const { user } = await requireUser(ctx);
    const limits: any =
      (
        await ctx.db
          .query("config")
          .withIndex("by_key", (q) => q.eq("key", "limits"))
          .unique()
      )?.value ?? {};
    const economy: any =
      (
        await ctx.db
          .query("config")
          .withIndex("by_key", (q) => q.eq("key", "economy"))
          .unique()
      )?.value ?? {};

    await consume(
      ctx,
      `comment:${user._id}`,
      limits.commentsPerDay ?? 60,
      24 * 3600_000,
    );

    if (!(await canAccessPost(ctx, user._id, args.postId))) {
      fail("FORBIDDEN", "Cannot comment on this post.");
    }

    if (args.parentId) {
      const parent = await ctx.db.get(args.parentId);
      if (
        !parent ||
        parent.postId !== args.postId ||
        parent.status !== "published"
      ) {
        fail("NOT_FOUND", "Parent comment not found.");
      }
    }

    const now = Date.now();
    const commentId: Id<"comments"> = await ctx.db.insert("comments", {
      postId: args.postId,
      authorId: user._id,
      parentId: args.parentId,
      bodyCipher: args.bodyCipher,
      bodyNonce: args.bodyNonce,
      algo: args.algo,
      aad: args.aad,
      status: "published",
      voteScore: 0,
      createdAt: now,
    });

    const post = await ctx.db.get(args.postId);
    if (post) {
      await ctx.db.patch(args.postId, { commentCount: post.commentCount + 1 });
      await ctx.db.insert("notifications", {
        userId: post.authorId,
        type: "comment",
        refType: "post",
        refId: args.postId,
        payload: { commenterId: user._id },
        createdAt: now,
      });
    }

    await award(ctx, {
      userId: user._id,
      amount: economy.commentReward ?? 1,
      idempotencyKey: `comment:${commentId}`,
      refType: "comment",
      refId: commentId,
      memo: "comment created",
      dailyCap: economy.maxDailyEarn ?? 200,
    });

    await noteActivity(ctx, user);
    return { commentId };
  },
});

export const remove = mutation({
  args: { commentId: v.id("comments") },
  handler: async (ctx, { commentId }): Promise<void> => {
    const { user } = await requireUser(ctx);
    const c = await ctx.db.get(commentId);
    if (!c) fail("NOT_FOUND");

    const isAuthor = c.authorId === user._id;
    if (!isAuthor) {
      // Mods can remove
      const post = await ctx.db.get(c.postId);
      if (post?.communityId) {
        const m = await ctx.db
          .query("communityMembers")
          .withIndex("by_community_user", (q) =>
            q.eq("communityId", post.communityId!).eq("userId", user._id),
          )
          .unique();
        if (
          !m ||
          m.status !== "active" ||
          (m.role !== "mod" && m.role !== "owner")
        ) {
          fail("FORBIDDEN");
        }
      } else {
        fail("FORBIDDEN");
      }
    }

    await ctx.db.patch(commentId, { status: "deleted", deletedAt: Date.now() });
    const post = await ctx.db.get(c.postId);
    if (post) {
      await ctx.db.patch(c.postId, {
        commentCount: Math.max(0, post.commentCount - 1),
      });
    }
  },
});

export const listByPost = query({
  args: { postId: v.id("posts"), limit: v.optional(v.number()) },
  returns: v.array(v.object({
    _id: v.id("comments"),
    postId: v.id("posts"),
    authorId: v.id("users"),
    authorHandle: v.string(),
    avatarSeed: v.string(),
    parentId: v.union(v.id("comments"), v.null()),
    bodyCipher: v.string(),
    bodyNonce: v.string(),
    algo: v.string(),
    aad: v.string(),
    voteScore: v.number(),
    createdAt: v.number(),
  })),
  handler: async (ctx, { postId, limit }) => {
    const { user } = await requireUser(ctx);
    if (!(await canAccessPost(ctx, user._id, postId))) fail("FORBIDDEN");

    const rows = await ctx.db
      .query("comments")
      .withIndex("by_post_createdAt", (q) =>
        q.eq("postId", postId).eq("status", "published"),
      )
      .order("desc")
      .take(Math.max(1, Math.min(limit ?? 50, 100)));

    const comments = [];
    for (const comment of rows) {
      const author = await ctx.db.get(comment.authorId);
      if (!author || author.deletedAt) continue;
      comments.push({
        _id: comment._id,
        postId: comment.postId,
        authorId: comment.authorId,
        authorHandle: author.handle,
        avatarSeed: author.avatarSeed,
        parentId: comment.parentId ?? null,
        bodyCipher: comment.bodyCipher,
        bodyNonce: comment.bodyNonce,
        algo: comment.algo,
        aad: comment.aad,
        voteScore: comment.voteScore,
        createdAt: comment.createdAt,
      });
    }
    return comments;
  },
});
