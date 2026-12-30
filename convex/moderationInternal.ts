import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { award } from "./lib/ledger";

export const payoutModAction = internalMutation({
  args: {
    modId: v.id("users"),
    communityId: v.optional(v.id("communities")),
    actionId: v.id("moderationActions"),
  },
  handler: async (ctx, a) => {
    const economy: any =
      (
        await ctx.db
          .query("config")
          .withIndex("by_key", (q) => q.eq("key", "economy"))
          .unique()
      )?.value ?? {};
    const amount: number = economy.modActionReward ?? 3;

    const ok = await award(ctx, {
      userId: a.modId,
      amount,
      idempotencyKey: `modAction:${a.actionId}`,
      refType: "moderation",
      refId: a.actionId,
      memo: "moderation action",
    });
    if (!ok) return { awarded: 0 };

    await ctx.db.patch(a.actionId, { pointsAwarded: amount });

    if (a.communityId) {
      const m = await ctx.db
        .query("communityMembers")
        .withIndex("by_community_user", (q) =>
          q.eq("communityId", a.communityId!).eq("userId", a.modId),
        )
        .unique();
      if (m) {
        await ctx.db.patch(m._id, {
          modPointsEarned: m.modPointsEarned + amount,
          updatedAt: Date.now(),
        });
      }
    }
    return { awarded: amount };
  },
});
