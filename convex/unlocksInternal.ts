import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { fail } from "./lib/errors";
import { applyTransaction } from "./lib/ledger";

export const getUnlockContext = internalQuery({
  args: { userId: v.id("users"), postId: v.id("posts") },
  handler: async (ctx, { userId, postId }) => {
    const post = await ctx.db.get(postId);
    if (!post || post.status !== "published") fail("NOT_FOUND");
    const buyer = await ctx.db.get(userId);
    if (!buyer) fail("UNAUTHENTICATED");

    const existing = await ctx.db
      .query("unlocks")
      .withIndex("by_user_post", (q) =>
        q.eq("userId", userId).eq("postId", postId),
      )
      .unique();

    return {
      isLocked: post.isLocked,
      price: post.price ?? 0,
      authorId: post.authorId,
      balance: buyer.pointsBalance,
      buyerPublicKey: buyer.publicKey ?? null,
      alreadyUnlocked: !!existing,
      existingEnvelopeId: existing?.envelopeId ?? null,
      custodianEnvelope:
        (
          await ctx.db
            .query("keyEnvelopes")
            .withIndex("by_ref_recipient", (q) =>
              q.eq("refId", postId).eq("recipientType", "custodian"),
            )
            .first()
        )?.wrappedKey ?? null,
    };
  },
});

export const commitUnlock = internalMutation({
  args: {
    userId: v.id("users"),
    postId: v.id("posts"),
    wrappedKey: v.string(),
    algo: v.string(),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const post = await ctx.db.get(args.postId);
    if (!post || post.status !== "published") fail("NOT_FOUND");
    if (!post.isLocked) fail("INVALID_INPUT", "Post is not locked.");
    if (post.authorId === args.userId) fail("OWN_POST");
    const price = post.price ?? 0;
    if (price < 1) fail("INVALID_INPUT", "Invalid price.");

    // idempotent fast path
    const existing = await ctx.db
      .query("unlocks")
      .withIndex("by_user_post", (q) =>
        q.eq("userId", args.userId).eq("postId", args.postId),
      )
      .unique();
    if (existing) {
      return {
        envelopeId: existing.envelopeId,
        pricePaid: existing.pricePaid,
        newBalance: null,
      };
    }

    const economy: any =
      (
        await ctx.db
          .query("config")
          .withIndex("by_key", (q) => q.eq("key", "economy"))
          .unique()
      )?.value ?? {};
    const feePct = economy.unlockFeePct ?? 10;
    const fee = Math.floor((price * feePct) / 100);
    const authorCut = price - fee;

    const now = Date.now();
    const txId = await applyTransaction(ctx, {
      type: "unlock",
      entries: [
        { accountType: "user", accountId: args.userId, amount: -price },
        { accountType: "user", accountId: post.authorId, amount: authorCut },
        { accountType: "system", accountId: "treasury", amount: fee },
      ],
      idempotencyKey: args.idempotencyKey,
      initiatorId: args.userId,
      refType: "post",
      refId: args.postId,
    });

    const envelopeId = await ctx.db.insert("keyEnvelopes", {
      scope: "post",
      refId: args.postId,
      recipientType: "user",
      recipientId: args.userId,
      wrappedKey: args.wrappedKey,
      algo: args.algo,
      keyVersion: 1,
      singleUse: true,
      createdAt: now,
    });

    await ctx.db.insert("unlocks", {
      userId: args.userId,
      postId: args.postId,
      authorId: post.authorId,
      pricePaid: price,
      transactionId: txId,
      envelopeId,
      idempotencyKey: args.idempotencyKey,
      createdAt: now,
    });

    await ctx.db.patch(args.postId, { unlockCount: post.unlockCount + 1 });

    await ctx.db.insert("notifications", {
      userId: post.authorId,
      type: "unlock",
      refType: "post",
      refId: args.postId,
      payload: { price, fee, authorCut },
      createdAt: now,
    });

    const buyer = await ctx.db.get(args.userId);
    return {
      envelopeId,
      pricePaid: price,
      newBalance: buyer?.pointsBalance ?? null,
    };
  },
});

export const releaseReservation = internalMutation({
  args: { userId: v.id("users"), postId: v.id("posts") },
  handler: async (ctx, a) => {
    const r = await ctx.db
      .query("unlockReservations")
      .withIndex("by_user_post", (q) =>
        q.eq("userId", a.userId).eq("postId", a.postId),
      )
      .unique();
    if (r) await ctx.db.delete(r._id);
  },
});
