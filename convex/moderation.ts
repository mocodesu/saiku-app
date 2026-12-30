import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { requireUser } from "./lib/authz";
import { fail } from "./lib/errors";
import { consume } from "./lib/ratelimit";

type ReportSummary = {
  _id: Id<"reports">;
  targetType: "post" | "comment" | "user" | "community";
  targetId: string;
  reason: string;
  status: "open" | "triaged" | "resolved" | "dismissed";
  createdAt: number;
};

export const createReport = mutation({
  args: {
    targetType: v.union(
      v.literal("post"),
      v.literal("comment"),
      v.literal("user"),
      v.literal("community"),
    ),
    targetId: v.string(),
    reason: v.union(
      v.literal("harassment"),
      v.literal("doxxing"),
      v.literal("spam"),
      v.literal("illegal"),
      v.literal("link"),
      v.literal("impersonation"),
      v.literal("other"),
    ),
    detailsCipher: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ reportId: Id<"reports"> }> => {
    const { user } = await requireUser(ctx);
    const limits: any =
      (
        await ctx.db
          .query("config")
          .withIndex("by_key", (q) => q.eq("key", "limits"))
          .unique()
      )?.value ?? {};
    await consume(
      ctx,
      `report:${user._id}`,
      limits.reportsPerDay ?? 10,
      24 * 3600_000,
    );

    let communityId: Id<"communities"> | undefined;

    if (args.targetType === "post") {
      const post = await ctx.db.get(args.targetId as Id<"posts">);
      if (!post) fail("NOT_FOUND");
      communityId = post.communityId;
      await ctx.db.patch(args.targetId as Id<"posts">, {
        reportCount: post.reportCount + 1,
      });
    } else if (args.targetType === "comment") {
      const c = await ctx.db.get(args.targetId as Id<"comments">);
      if (!c) fail("NOT_FOUND");
      const post = await ctx.db.get(c.postId);
      communityId = post?.communityId;
    } else if (args.targetType === "user") {
      const u = await ctx.db.get(args.targetId as Id<"users">);
      if (!u) fail("NOT_FOUND");
    } else {
      const c = await ctx.db.get(args.targetId as Id<"communities">);
      if (!c) fail("NOT_FOUND");
      communityId = c._id;
    }

    const now = Date.now();
    const reportId = await ctx.db.insert("reports", {
      reporterId: user._id,
      targetType: args.targetType,
      targetId: args.targetId,
      communityId,
      reason: args.reason,
      detailsCipher: args.detailsCipher,
      status: "open",
      createdAt: now,
    });

    // Notify community mods (or security for global targets)
    if (communityId) {
      const mods = await ctx.db
        .query("communityMembers")
        .withIndex("by_community_role", (q) =>
          q
            .eq("communityId", communityId!)
            .eq("role", "mod")
            .eq("status", "active"),
        )
        .collect();
      for (const m of mods) {
        await ctx.db.insert("notifications", {
          userId: m.userId,
          type: "mod",
          refType: "report",
          refId: reportId,
          payload: { reason: args.reason, targetType: args.targetType },
          createdAt: now,
        });
      }
    }

    return { reportId };
  },
});

export const assignReport = mutation({
  args: { reportId: v.id("reports") },
  handler: async (ctx, { reportId }): Promise<void> => {
    const { user } = await requireUser(ctx);
    const r = await ctx.db.get(reportId);
    if (!r) fail("NOT_FOUND");
    if (r.status !== "open") fail("INVALID_INPUT", "Report not open.");

    if (r.communityId) {
      const m = await ctx.db
        .query("communityMembers")
        .withIndex("by_community_user", (q) =>
          q.eq("communityId", r.communityId!).eq("userId", user._id),
        )
        .unique();
      if (
        !m ||
        m.status !== "active" ||
        (m.role !== "mod" && m.role !== "owner")
      ) {
        fail("FORBIDDEN");
      }
    } else if (user.systemRole !== "security" && user.systemRole !== "admin") {
      fail("FORBIDDEN");
    }

    await ctx.db.patch(reportId, {
      status: "triaged",
      assignedModId: user._id,
    });
  },
});

export const resolveReport = mutation({
  args: {
    reportId: v.id("reports"),
    action: v.union(
      v.literal("removePost"),
      v.literal("removeComment"),
      v.literal("ban"),
      v.literal("warn"),
      v.literal("dismiss"),
    ),
    reasonCipher: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    pointsAwarded: number;
    actionId: Id<"moderationActions"> | null;
  }> => {
    const { user } = await requireUser(ctx);
    const r = await ctx.db.get(args.reportId);
    if (!r) fail("NOT_FOUND");
    if (r.status === "resolved" || r.status === "dismissed") {
      fail("INVALID_INPUT", "Report already closed.");
    }

    if (r.communityId) {
      const m = await ctx.db
        .query("communityMembers")
        .withIndex("by_community_user", (q) =>
          q.eq("communityId", r.communityId!).eq("userId", user._id),
        )
        .unique();
      if (
        !m ||
        m.status !== "active" ||
        (m.role !== "mod" && m.role !== "owner")
      ) {
        fail("FORBIDDEN");
      }
    } else if (user.systemRole !== "security" && user.systemRole !== "admin") {
      fail("FORBIDDEN");
    }

    const now = Date.now();

    // Apply the action
    if (args.action === "removePost" && r.targetType === "post") {
      const post = await ctx.db.get(r.targetId as Id<"posts">);
      if (post && post.status === "published") {
        await ctx.db.patch(post._id, {
          status: "removed",
          removedBy: user._id,
          removeReasonCipher: args.reasonCipher,
          updatedAt: now,
        });
      }
    } else if (args.action === "removeComment" && r.targetType === "comment") {
      const c = await ctx.db.get(r.targetId as Id<"comments">);
      if (c && c.status === "published") {
        await ctx.db.patch(c._id, { status: "removed", deletedAt: now });
        const post = await ctx.db.get(c.postId);
        if (post) {
          await ctx.db.patch(c.postId, {
            commentCount: Math.max(0, post.commentCount - 1),
          });
        }
      }
    } else if (
      args.action === "ban" &&
      r.targetType === "user" &&
      r.communityId
    ) {
      const target = await ctx.db.get(r.targetId as Id<"users">);
      if (target) {
        const m = await ctx.db
          .query("communityMembers")
          .withIndex("by_community_user", (q) =>
            q.eq("communityId", r.communityId!).eq("userId", target._id),
          )
          .unique();
        if (m && m.status !== "banned") {
          const wasActive = m.status === "active";
          await ctx.db.patch(m._id, { status: "banned", updatedAt: now });
          if (wasActive) {
            const c = await ctx.db.get(r.communityId!);
            if (c) {
              await ctx.db.patch(r.communityId!, {
                memberCount: Math.max(0, c.memberCount - 1),
              });
            }
          }
        }
      }
    }

    // Close the report
    await ctx.db.patch(args.reportId, {
      status: args.action === "dismiss" ? "dismissed" : "resolved",
      resolution: args.action,
      resolvedAt: now,
    });

    // Dismissals earn no points (prevents rubber-stamping)
    let actionId: Id<"moderationActions"> | null = null;
    if (args.action !== "dismiss") {
      actionId = await ctx.db.insert("moderationActions", {
        modId: user._id,
        communityId: r.communityId,
        action:
          args.action === "removePost"
            ? "removePost"
            : args.action === "removeComment"
              ? "removeComment"
              : args.action === "ban"
                ? "ban"
                : "warn",
        targetType: r.targetType,
        targetId: r.targetId,
        reportId: r._id,
        reasonCipher: args.reasonCipher,
        pointsAwarded: 0,
        createdAt: now,
      });

      await ctx.runMutation(internal.moderationInternal.payoutModAction, {
        modId: user._id,
        communityId: r.communityId,
        actionId,
      });
    }

    return { pointsAwarded: args.action === "dismiss" ? 0 : 3, actionId };
  },
});

export const queue = query({
  args: {
    communityId: v.optional(v.id("communities")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, { communityId, limit }) => {
    const { user } = await requireUser(ctx);

    if (communityId) {
      const m = await ctx.db
        .query("communityMembers")
        .withIndex("by_community_user", (q) =>
          q.eq("communityId", communityId).eq("userId", user._id),
        )
        .unique();
      if (
        !m ||
        m.status !== "active" ||
        (m.role !== "mod" && m.role !== "owner")
      ) {
        fail("FORBIDDEN");
      }

      const rows = await ctx.db
        .query("reports")
        .withIndex("by_community_status", (q) =>
          q.eq("communityId", communityId).eq("status", "open"),
        )
        .order("desc")
        .take(limit ?? 50);

      return rows.map((r): ReportSummary => ({
        _id: r._id,
        targetType: r.targetType,
        targetId: r.targetId,
        reason: r.reason,
        status: r.status,
        createdAt: r.createdAt,
      }));
    }

    // Global queue — security/admin only
    if (user.systemRole !== "security" && user.systemRole !== "admin")
      fail("FORBIDDEN");

    const rows = await ctx.db
      .query("reports")
      .withIndex("by_status_createdAt", (q) => q.eq("status", "open"))
      .order("desc")
      .take(limit ?? 50);

    return rows.map((r): ReportSummary => ({
      _id: r._id,
      targetType: r.targetType,
      targetId: r.targetId,
      reason: r.reason,
      status: r.status,
      createdAt: r.createdAt,
    }));
  },
});

export const myStats = query({
  args: {},
  handler: async (ctx) => {
    const { user } = await requireUser(ctx);
    const actions = await ctx.db
      .query("moderationActions")
      .withIndex("by_mod_createdAt", (q) => q.eq("modId", user._id))
      .order("desc")
      .take(100);
    return {
      totalActions: actions.length,
      pointsEarned: actions.reduce((s, a) => s + a.pointsAwarded, 0),
    };
  },
});
