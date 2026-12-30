import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { noteActivity, requireUser } from "./lib/authz";
import { fail } from "./lib/errors";
import { award } from "./lib/ledger";
import { consume } from "./lib/ratelimit";

const envelopeArg = v.object({
  recipientType: v.union(
    v.literal("user"),
    v.literal("communityKey"),
    v.literal("communityPublic"),
    v.literal("custodian"),
    v.literal("public"),
  ),
  recipientId: v.optional(v.string()),
  wrappedKey: v.string(),
  algo: v.string(),
  keyVersion: v.number(),
});

export const create = mutation({
  args: {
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
    communityId: v.optional(v.id("communities")),
    titleCipher: v.optional(v.string()),
    bodyCipher: v.string(),
    bodyNonce: v.string(),
    algo: v.string(),
    aad: v.string(),
    matureFlag: v.boolean(),
    price: v.optional(v.number()),
    clientClaimedLinkFree: v.boolean(),
    envelopes: v.array(envelopeArg),
    idempotencyKey: v.string(),
  },
  returns: v.object({ postId: v.id("posts") }),
  handler: async (ctx, args) => {
    const { user } = await requireUser(ctx);
    const duplicate = await ctx.db
      .query("posts")
      .withIndex("by_author_idempotencyKey", (q) =>
        q.eq("authorId", user._id).eq("idempotencyKey", args.idempotencyKey),
      )
      .unique();
    if (duplicate) return { postId: duplicate._id };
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
      `post:${user._id}`,
      limits.postsPerDay ?? 10,
      24 * 3600_000,
    );

    const securityCfg: any =
      (
        await ctx.db
          .query("config")
          .withIndex("by_key", (q) => q.eq("key", "security"))
          .unique()
      )?.value ?? {};
    if (securityCfg.emailVerificationRequired && !user.emailVerified) {
      fail("FORBIDDEN", "Verify your email to post.");
    }

    const isLocked = args.visibility === "locked";
    if (isLocked) {
      if (
        !args.price ||
        args.price < (economy.minPrice ?? 1) ||
        args.price > (economy.maxPrice ?? 500)
      ) {
        fail("INVALID_INPUT", "Price out of range.");
      }
      if (!args.envelopes.some((e) => e.recipientType === "custodian")) {
        fail("INVALID_INPUT", "Locked posts require a custodian envelope.");
      }
    }

    if (args.visibility === "community") {
      if (!args.communityId) fail("INVALID_INPUT", "communityId required.");
      const membership = await ctx.db
        .query("communityMembers")
        .withIndex("by_community_user", (q) =>
          q.eq("communityId", args.communityId!).eq("userId", user._id),
        )
        .unique();
      if (!membership || membership.status !== "active")
        fail("FORBIDDEN", "Not a member.");
    }

    if (!args.clientClaimedLinkFree) fail("LINK_NOT_ALLOWED");
    const maxTextLength = limits.maxTextLength ?? 5000;
    if (args.bodyCipher.length > maxTextLength * 8 + 4096) {
      fail("INVALID_INPUT", "Post content is too long.");
    }
    if (
      args.visibility === "public" &&
      !args.envelopes.some((envelope) => envelope.recipientType === "public")
    ) {
      fail("INVALID_INPUT", "Public posts require a public key envelope.");
    }
    if (
      args.titleCipher &&
      args.titleCipher.length > (limits.maxTitleLength ?? 140) * 4
    ) {
      fail("INVALID_INPUT", "Title too long.");
    }

    const now = Date.now();
    const postId = await ctx.db.insert("posts", {
      authorId: user._id,
      communityId: args.communityId,
      kind: args.kind,
      visibility: args.visibility,
      titleCipher: args.titleCipher,
      bodyCipher: args.bodyCipher,
      bodyNonce: args.bodyNonce,
      algo: args.algo,
      aad: args.aad,
      isLocked,
      price: isLocked ? args.price : undefined,
      matureFlag: args.matureFlag,
      clientClaimedLinkFree: args.clientClaimedLinkFree,
      idempotencyKey: args.idempotencyKey,
      status: "published",
      voteScore: 0,
      commentCount: 0,
      unlockCount: 0,
      reportCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    for (const env of args.envelopes) {
      await ctx.db.insert("keyEnvelopes", {
        scope: "post",
        refId: postId,
        recipientType: env.recipientType,
        recipientId: env.recipientId,
        wrappedKey: env.wrappedKey,
        algo: env.algo,
        keyVersion: env.keyVersion,
        singleUse:
          env.recipientType === "custodian" || env.recipientType === "user",
        createdAt: now,
      });
    }

    await award(ctx, {
      userId: user._id,
      amount: economy.postReward ?? 2,
      idempotencyKey: `post:${args.idempotencyKey}`,
      refType: "post",
      refId: postId,
      memo: "post created",
      dailyCap: economy.maxDailyEarn ?? 200,
    });

    await noteActivity(ctx, user);
    return { postId };
  },
});

export const get = query({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const { user } = await requireUser(ctx);
    const post = await ctx.db.get(postId);
    if (!post || post.status === "deleted") fail("NOT_FOUND");

    const isAuthor = post.authorId === user._id;
    let entitled = isAuthor;

    if (!entitled && post.isLocked) {
      const unlock = await ctx.db
        .query("unlocks")
        .withIndex("by_user_post", (q) =>
          q.eq("userId", user._id).eq("postId", postId),
        )
        .unique();
      entitled = !!unlock;
    } else if (!entitled && post.communityId) {
      const m = await ctx.db
        .query("communityMembers")
        .withIndex("by_community_user", (q) =>
          q.eq("communityId", post.communityId!).eq("userId", user._id),
        )
        .unique();
      entitled = m?.status === "active";
    } else if (!entitled && post.visibility === "public") {
      entitled = true;
    }

    if (!entitled) {
      return {
        _id: post._id,
        kind: post.kind,
        visibility: post.visibility,
        communityId: post.communityId,
        authorId: post.authorId,
        isLocked: post.isLocked,
        price: post.price ?? null,
        matureFlag: post.matureFlag,
        voteScore: post.voteScore,
        commentCount: post.commentCount,
        unlockCount: post.unlockCount,
        createdAt: post.createdAt,
        locked: true as const,
      };
    }

    // Choose the right envelope to return
    let envelope: { wrappedKey: string; algo: string } | null = null;
    let communityEnvelope: { wrappedKey: string; algo: string } | null = null;

    if (post.isLocked && !isAuthor) {
      const env = await ctx.db
        .query("keyEnvelopes")
        .withIndex("by_ref_recipient", (q) =>
          q
            .eq("refId", postId)
            .eq("recipientType", "user")
            .eq("recipientId", user._id),
        )
        .first();
      if (env) envelope = { wrappedKey: env.wrappedKey, algo: env.algo };
    } else if (post.communityId) {
      const env = await ctx.db
        .query("keyEnvelopes")
        .withIndex("by_ref_recipient", (q) =>
          q.eq("refId", postId).eq("recipientType", "communityKey"),
        )
        .first();
      if (env) envelope = { wrappedKey: env.wrappedKey, algo: env.algo };

      // Also return the viewer's membership envelope so they can unwrap CK_comm
      if (!isAuthor) {
        const cenv = await ctx.db
          .query("keyEnvelopes")
          .withIndex("by_ref_recipient", (q) =>
            q
              .eq("refId", post.communityId!)
              .eq("recipientType", "user")
              .eq("recipientId", user._id),
          )
          .first();
        if (cenv)
          communityEnvelope = { wrappedKey: cenv.wrappedKey, algo: cenv.algo };
      }
    } else {
      const env = await ctx.db
        .query("keyEnvelopes")
        .withIndex("by_ref_recipient", (q) =>
          q.eq("refId", postId).eq("recipientType", "public"),
        )
        .first();
      if (env) envelope = { wrappedKey: env.wrappedKey, algo: env.algo };
    }

    return {
      _id: post._id,
      kind: post.kind,
      visibility: post.visibility,
      communityId: post.communityId,
      authorId: post.authorId,
      titleCipher: post.titleCipher,
      bodyCipher: post.bodyCipher,
      bodyNonce: post.bodyNonce,
      algo: post.algo,
      aad: post.aad,
      isLocked: post.isLocked,
      price: post.price ?? null,
      matureFlag: post.matureFlag,
      voteScore: post.voteScore,
      commentCount: post.commentCount,
      unlockCount: post.unlockCount,
      createdAt: post.createdAt,
      locked: false as const,
      envelope,
      communityEnvelope,
    };
  },
});

export const listFeed = query({
  args: {
    communityId: v.optional(v.id("communities")),
    limit: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const { user } = await requireUser(ctx);
    const limit = Math.min(args.limit ?? 20, 50);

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

    const base = args.communityId
      ? ctx.db
          .query("posts")
          .withIndex("by_community_createdAt", (q) =>
            q.eq("communityId", args.communityId!).eq("status", "published"),
          )
      : ctx.db
          .query("posts")
          .withIndex("by_status_createdAt", (q) => q.eq("status", "published"));

    const page = await base
      .order("desc")
      .paginate({ cursor: args.cursor ?? null, numItems: limit });

    const items = [];
    for (const post of page.page) {
      if (args.communityId && post.communityId !== args.communityId) continue;
      if (!args.communityId && post.visibility === "community") continue;
      if (user.settings.safeSearch && post.matureFlag) continue;

      const isAuthor = post.authorId === user._id;
      let unlocked = !post.isLocked || isAuthor;
      if (post.isLocked && !isAuthor) {
        const u = await ctx.db
          .query("unlocks")
          .withIndex("by_user_post", (q) =>
            q.eq("userId", user._id).eq("postId", post._id),
          )
          .unique();
        unlocked = !!u;
      }

      items.push({
        _id: post._id,
        kind: post.kind,
        visibility: post.visibility,
        communityId: post.communityId,
        authorId: post.authorId,
        matureFlag: post.matureFlag,
        isLocked: post.isLocked,
        price: post.price,
        voteScore: post.voteScore,
        commentCount: post.commentCount,
        unlockCount: post.unlockCount,
        createdAt: post.createdAt,
        locked: !unlocked,
        bodyCipher: unlocked ? post.bodyCipher : undefined,
        bodyNonce: unlocked ? post.bodyNonce : undefined,
        aad: unlocked ? post.aad : undefined,
        algo: unlocked ? post.algo : undefined,
      });
    }

    return { items, nextCursor: page.continueCursor, isDone: page.isDone };
  },
});

export const remove = mutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const { user } = await requireUser(ctx);
    const post = await ctx.db.get(postId);
    if (!post) fail("NOT_FOUND");
    if (post.authorId !== user._id) fail("FORBIDDEN");
    await ctx.db.patch(postId, {
      status: "deleted",
      deletedAt: Date.now(),
      updatedAt: Date.now(),
    });
    await noteActivity(ctx, user);
  },
});
