import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { noteActivity, requireUser } from "./lib/authz";
import { fail } from "./lib/errors";
import { applyTransaction } from "./lib/ledger";

export const getBalance = query({
  args: {},
  handler: async (ctx) => {
    const { user } = await requireUser(ctx);
    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    const entries = await ctx.db
      .query("ledgerEntries")
      .withIndex("by_account_createdAt", (q) =>
        q
          .eq("accountType", "user")
          .eq("accountId", user._id)
          .gte("createdAt", dayStart.getTime()),
      )
      .collect();
    const earnedToday = entries
      .filter((e) => e.amount > 0)
      .reduce((s, e) => s + e.amount, 0);
    return { balance: user.pointsBalance, earnedToday };
  },
});

export const listLedger = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { limit }) => {
    const { user } = await requireUser(ctx);
    const entries = await ctx.db
      .query("ledgerEntries")
      .withIndex("by_account_createdAt", (q) =>
        q.eq("accountType", "user").eq("accountId", user._id),
      )
      .order("desc")
      .take(limit ?? 50);
    const out = [];
    for (const e of entries) {
      const tx = await ctx.db.get(e.transactionId);
      out.push({
        amount: e.amount,
        balanceAfter: e.balanceAfter,
        createdAt: e.createdAt,
        type: tx?.type,
        refType: tx?.refType,
        refId: tx?.refId,
        memo: tx?.memo,
      });
    }
    return out;
  },
});

export const claimDaily = mutation({
  args: {},
  handler: async (ctx) => {
    const { user } = await requireUser(ctx);
    const day = new Date().toISOString().slice(0, 10);
    const existing = await ctx.db
      .query("dailyClaims")
      .withIndex("by_user_day", (q) => q.eq("userId", user._id).eq("day", day))
      .unique();
    if (existing) fail("INVALID_INPUT", "Already claimed today.");

    const economy: any =
      (
        await ctx.db
          .query("config")
          .withIndex("by_key", (q) => q.eq("key", "economy"))
          .unique()
      )?.value ?? {};
    const points = economy.dailyClaim ?? 5;

    await applyTransaction(ctx, {
      type: "daily",
      entries: [
        { accountType: "system", accountId: "rewardPool", amount: -points },
        { accountType: "user", accountId: user._id, amount: points },
      ],
      idempotencyKey: `daily:${user._id}:${day}`,
      initiatorId: user._id,
      refType: "claim",
      refId: day,
    });
    await ctx.db.insert("dailyClaims", {
      userId: user._id,
      day,
      points,
      claimedAt: Date.now(),
    });
    await noteActivity(ctx, user);
    return { points, day };
  },
});
