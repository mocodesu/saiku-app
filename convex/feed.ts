import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireUser } from "./lib/authz";
import { fail } from "./lib/errors";

const feedPost = v.object({
  _id: v.id("posts"),
  kind: v.union(
    v.literal("confession"),
    v.literal("riskyText"),
    v.literal("gossip"),
    v.literal("lead"),
    v.literal("discussion"),
  ),
  visibility: v.union(
    v.literal("public"),
    v.literal("community"),
    v.literal("locked"),
  ),
  communityId: v.union(v.id("communities"), v.null()),
  authorId: v.id("users"),
  authorHandle: v.string(),
  avatarSeed: v.string(),
  isAuthor: v.boolean(),
  bodyCipher: v.optional(v.string()),
  bodyNonce: v.optional(v.string()),
  algo: v.optional(v.string()),
  aad: v.optional(v.string()),
  envelope: v.union(
    v.object({ wrappedKey: v.string(), algo: v.string() }),
    v.null(),
  ),
  isLocked: v.boolean(),
  locked: v.boolean(),
  price: v.union(v.number(), v.null()),
  matureFlag: v.boolean(),
  voteScore: v.number(),
  commentCount: v.number(),
  unlockCount: v.number(),
  createdAt: v.number(),
  myVote: v.union(v.literal(1), v.literal(-1), v.null()),
});

export const page = query({
  args: {
    paginationOpts: paginationOptsValidator,
    sort: v.union(v.literal("latest"), v.literal("trending")),
    communityId: v.optional(v.id("communities")),
  },
  returns: v.object({
    page: v.array(feedPost),
    continueCursor: v.string(),
    isDone: v.boolean(),
    splitCursor: v.optional(v.union(v.string(), v.null())),
    pageStatus: v.optional(
      v.union(
        v.literal("SplitRecommended"),
        v.literal("SplitRequired"),
        v.null(),
      ),
    ),
  }),
  handler: async (ctx, args) => {
    const { user } = await requireUser(ctx);
    if (args.communityId) {
      const membership = await ctx.db
        .query("communityMembers")
        .withIndex("by_community_user", (q) =>
          q.eq("communityId", args.communityId!).eq("userId", user._id),
        )
        .unique();
      if (!membership || membership.status !== "active") {
        fail("FORBIDDEN", "Join the community to view its feed.");
      }
    }

    const result = args.communityId
      ? args.sort === "trending"
        ? await ctx.db
            .query("posts")
            .withIndex("by_community_score", (q) =>
              q
                .eq("communityId", args.communityId!)
                .eq("status", "published"),
            )
            .order("desc")
            .paginate(args.paginationOpts)
        : await ctx.db
            .query("posts")
            .withIndex("by_community_createdAt", (q) =>
              q
                .eq("communityId", args.communityId!)
                .eq("status", "published"),
            )
            .order("desc")
            .paginate(args.paginationOpts)
      : args.sort === "trending"
        ? await ctx.db
            .query("posts")
            .withIndex("by_visibility_status_score", (q) =>
              q.eq("visibility", "public").eq("status", "published"),
            )
            .order("desc")
            .paginate(args.paginationOpts)
        : await ctx.db
            .query("posts")
            .withIndex("by_status_createdAt", (q) =>
              q.eq("status", "published"),
            )
            .order("desc")
            .paginate(args.paginationOpts);

    const items = [];
    for (const post of result.page) {
      if (user.settings.safeSearch && post.matureFlag) continue;
      if (!args.communityId && post.visibility === "community") continue;

      const author = await ctx.db.get(post.authorId);
      if (!author || author.deletedAt) continue;

      const isAuthor = post.authorId === user._id;
      let unlocked = !post.isLocked || isAuthor;
      if (post.isLocked && !isAuthor) {
        const unlock = await ctx.db
          .query("unlocks")
          .withIndex("by_user_post", (q) =>
            q.eq("userId", user._id).eq("postId", post._id),
          )
          .unique();
        unlocked = !!unlock;
      }

      const vote = await ctx.db
        .query("votes")
        .withIndex("by_user_target", (q) =>
          q
            .eq("userId", user._id)
            .eq("targetType", "post")
            .eq("targetId", post._id),
        )
        .unique();

      let envelope: { wrappedKey: string; algo: string } | null = null;
      if (unlocked && post.visibility === "public") {
        const row = await ctx.db
          .query("keyEnvelopes")
          .withIndex("by_ref_recipient", (q) =>
            q.eq("refId", post._id).eq("recipientType", "public"),
          )
          .first();
        if (row) envelope = { wrappedKey: row.wrappedKey, algo: row.algo };
      } else if (unlocked && args.communityId) {
        const row = await ctx.db
          .query("keyEnvelopes")
          .withIndex("by_ref_recipient", (q) =>
            q.eq("refId", post._id).eq("recipientType", "communityKey"),
          )
          .first();
        if (row) envelope = { wrappedKey: row.wrappedKey, algo: row.algo };
      }

      items.push({
        _id: post._id,
        kind: post.kind,
        visibility: post.visibility,
        communityId: post.communityId ?? null,
        authorId: post.authorId,
        authorHandle: author.handle,
        avatarSeed: author.avatarSeed,
        isAuthor,
        bodyCipher: unlocked ? post.bodyCipher : undefined,
        bodyNonce: unlocked ? post.bodyNonce : undefined,
        algo: unlocked ? post.algo : undefined,
        aad: unlocked ? post.aad : undefined,
        envelope,
        isLocked: post.isLocked,
        locked: !unlocked,
        price: post.price ?? null,
        matureFlag: post.matureFlag,
        voteScore: post.voteScore,
        commentCount: post.commentCount,
        unlockCount: post.unlockCount,
        createdAt: post.createdAt,
        myVote: vote?.value ?? null,
      });
    }

    return { ...result, page: items };
  },
});
