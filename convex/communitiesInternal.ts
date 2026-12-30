import { v } from "convex/values";
import { internalQuery } from "./_generated/server";

export const getCommunityById = internalQuery({
  args: { communityId: v.id("communities") },
  handler: async (ctx, { communityId }) => {
    const c = await ctx.db.get(communityId);
    if (!c) return null;
    return {
      _id: c._id,
      slug: c.slug,
      ownerId: c.ownerId,
      visibility: c.visibility,
      archived: !!c.archivedAt,
    };
  },
});

export const getMembership = internalQuery({
  args: { communityId: v.id("communities"), userId: v.id("users") },
  handler: async (ctx, { communityId, userId }) => {
    const m = await ctx.db
      .query("communityMembers")
      .withIndex("by_community_user", (q) =>
        q.eq("communityId", communityId).eq("userId", userId),
      )
      .unique();
    if (!m) return null;
    return {
      _id: m._id,
      role: m.role,
      status: m.status,
    };
  },
});
