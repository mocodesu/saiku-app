import { internalMutation } from "./_generated/server";

export const seedConfig = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();

    const defaults: Record<string, any> = {
      economy: {
        postReward: 2,
        commentReward: 1,
        upvoteReceivedReward: 1,
        upvotePerPostCap: 20,
        dailyClaim: 5,
        modActionReward: 3,
        unlockFeePct: 10,
        minPrice: 1,
        maxPrice: 500,
        maxDailyEarn: 200,
        newAccountEarnCap: 50,
        newAccountDays: 7,
        voteWeightDelayHours: 24,
      },
      limits: {
        signUpPerIpPerHour: 5,
        signInPerIpPerHour: 20,
        postsPerDay: 10,
        commentsPerDay: 60,
        reportsPerDay: 10,
        votesPerDay: 200,
        unlocksPerMinute: 30,
        securityLogsPerMinute: 60,
        maxTextLength: 5000,
        maxTitleLength: 140,
      },
      security: {
        lockoutThreshold: 3,
        lockoutMs: 15 * 60 * 1000,
        accessTokenTtlSec: 900,
        refreshTokenTtlMs: 30 * 24 * 3600 * 1000,
        emailVerificationRequired: false, // ← dev default; flip to true when verify flow is built
      },
    };

    const results: Record<string, "created" | "exists"> = {};
    for (const [key, value] of Object.entries(defaults)) {
      const existing = await ctx.db
        .query("config")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique();
      if (existing) {
        results[key] = "exists";
      } else {
        await ctx.db.insert("config", { key, value, updatedAt: now });
        results[key] = "created";
      }
    }
    return results;
  },
});
