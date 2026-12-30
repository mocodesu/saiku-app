"use node";

import { ConvexError, v } from "convex/values";
import { createHmac, randomUUID } from "node:crypto";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";

export const unlock = action({
  args: { postId: v.id("posts"), idempotencyKey: v.string() },
  handler: async (ctx, { postId, idempotencyKey }): Promise<any> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ code: "UNAUTHENTICATED" });
    const userId = identity.subject as any;

    const c: any = await ctx.runQuery(
      internal.unlocksInternal.getUnlockContext,
      { userId, postId },
    );
    if (c.alreadyUnlocked)
      return { envelopeId: c.existingEnvelopeId, alreadyUnlocked: true };
    if (!c.isLocked)
      throw new ConvexError({
        code: "INVALID_INPUT",
        message: "Post is free.",
      });
    if (c.authorId === userId) throw new ConvexError({ code: "OWN_POST" });
    if (c.balance < c.price) {
      throw new ConvexError({
        code: "INSUFFICIENT_POINTS",
        required: c.price,
        available: c.balance,
      });
    }
    if (!c.custodianEnvelope || !c.buyerPublicKey) {
      throw new ConvexError({ code: "CUSTODIAN_UNAVAILABLE" });
    }

    const nonce = randomUUID();
    const proof = createHmac("sha256", process.env.CUSTODIAN_HMAC_SECRET!)
      .update(`${userId}|${postId}|${c.price}|${nonce}`)
      .digest("hex");

    let wrappedKey: string, algo: string;
    try {
      const res = await fetch(`${process.env.CUSTODIAN_URL}/rewrap`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          postId,
          custodianEnvelope: c.custodianEnvelope,
          recipientPublicKey: c.buyerPublicKey,
          price: c.price,
          nonce,
          proof,
        }),
      });
      if (!res.ok) throw new Error(`custodian ${res.status}`);
      const body = (await res.json()) as { wrappedKey: string; algo: string };
      wrappedKey = body.wrappedKey;
      algo = body.algo;
    } catch {
      throw new ConvexError({ code: "CUSTODIAN_UNAVAILABLE" });
    }

    const result: any = await ctx.runMutation(
      internal.unlocksInternal.commitUnlock,
      {
        userId,
        postId,
        wrappedKey,
        algo,
        idempotencyKey,
      },
    );
    return { ...result, alreadyUnlocked: false };
  },
});
