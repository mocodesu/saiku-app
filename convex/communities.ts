import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { noteActivity, requireUser } from "./lib/authz";
import { fail } from "./lib/errors";
import { award } from "./lib/ledger";
import { consume } from "./lib/ratelimit";

const surveyQuestionArg = v.object({
  id: v.string(),
  prompt: v.string(),
  kind: v.union(v.literal("text"), v.literal("choice")),
  choices: v.optional(v.array(v.string())),
  required: v.boolean(),
});

type MembershipState = {
  _id: Id<"communityMembers">;
  role: "owner" | "mod" | "member";
  status: "active" | "banned" | "left" | "approved_pending_key";
};

type CommunityRow = {
  _id: Id<"communities">;
  slug: string;
  ownerId: Id<"users">;
  visibility: "public" | "private";
  archived: boolean;
};

// ───────────────────────────── create ─────────────────────────────

export const create = mutation({
  args: {
    name: v.string(),
    slug: v.string(),
    description: v.optional(v.string()),
    rules: v.optional(v.string()),
    visibility: v.union(v.literal("public"), v.literal("private")),
    requiresSurvey: v.boolean(),
    surveyQuestions: v.optional(v.array(surveyQuestionArg)),
    minPointsToJoin: v.optional(v.number()),
    publicKey: v.string(),
    wrappedPrivateKey: v.string(),
  },
  handler: async (ctx, args): Promise<{ communityId: Id<"communities"> }> => {
    const { user } = await requireUser(ctx);

    const slug = args.slug.trim().toLowerCase();
    if (!/^[a-z0-9-]{3,32}$/.test(slug)) {
      fail(
        "INVALID_INPUT",
        "Slug must be 3–32 chars, lowercase letters/numbers/hyphens.",
      );
    }
    const existing = await ctx.db
      .query("communities")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (existing) fail("INVALID_INPUT", "Slug already taken.");

    if (args.name.trim().length < 2 || args.name.length > 80) {
      fail("INVALID_INPUT", "Name must be 2–80 characters.");
    }
    if (
      args.requiresSurvey &&
      (!args.surveyQuestions || args.surveyQuestions.length === 0)
    ) {
      fail(
        "INVALID_INPUT",
        "Survey-enabled communities need at least one question.",
      );
    }

    const economy: any =
      (
        await ctx.db
          .query("config")
          .withIndex("by_key", (q) => q.eq("key", "economy"))
          .unique()
      )?.value ?? {};
    const minPrice = economy.minPrice ?? 1;

    await consume(ctx, `communityCreate:${user._id}`, 5, 24 * 3600_000);

    const now = Date.now();
    const communityId = await ctx.db.insert("communities", {
      name: args.name.trim(),
      slug,
      description: args.description?.trim(),
      rules: args.rules?.trim(),
      ownerId: user._id,
      visibility: args.visibility,
      requiresSurvey: args.requiresSurvey,
      surveyQuestions: args.surveyQuestions,
      minPointsToJoin: args.minPointsToJoin,
      publicKey: args.publicKey,
      wrappedPrivateKey: args.wrappedPrivateKey,
      keyVersion: 1,
      memberCount: 1,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("communityMembers", {
      communityId,
      userId: user._id,
      role: "owner",
      status: "active",
      joinedAt: now,
      modPointsEarned: 0,
      updatedAt: now,
    });

    await award(ctx, {
      userId: user._id,
      amount: 5,
      idempotencyKey: `community:create:${communityId}`,
      refType: "community",
      refId: communityId,
      memo: "community created",
    });

    await noteActivity(ctx, user);
    void minPrice;
    return { communityId };
  },
});

// ───────────────────────────── update ─────────────────────────────

export const update = mutation({
  args: {
    communityId: v.id("communities"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    rules: v.optional(v.string()),
    minPointsToJoin: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<void> => {
    const { user } = await requireUser(ctx);
    const c = await ctx.db.get(args.communityId);
    if (!c) fail("NOT_FOUND");
    if (c.ownerId !== user._id) {
      const m = await ctx.db
        .query("communityMembers")
        .withIndex("by_community_user", (q) =>
          q.eq("communityId", args.communityId).eq("userId", user._id),
        )
        .unique();
      if (!m || m.role !== "mod" || m.status !== "active") fail("FORBIDDEN");
    }
    await ctx.db.patch(args.communityId, {
      name: args.name?.trim() ?? c.name,
      description:
        args.description !== undefined
          ? args.description.trim()
          : c.description,
      rules: args.rules !== undefined ? args.rules.trim() : c.rules,
      minPointsToJoin:
        args.minPointsToJoin !== undefined
          ? args.minPointsToJoin
          : c.minPointsToJoin,
      updatedAt: Date.now(),
    });
  },
});

// ─────────────────────── moderator promotion ──────────────────────

export const setModerators = mutation({
  args: {
    communityId: v.id("communities"),
    userId: v.id("users"),
    promote: v.boolean(),
  },
  handler: async (ctx, { communityId, userId, promote }): Promise<void> => {
    const { user } = await requireUser(ctx);
    const c = await ctx.db.get(communityId);
    if (!c) fail("NOT_FOUND");
    if (c.ownerId !== user._id)
      fail("FORBIDDEN", "Only owner can promote/demote.");

    const target = await ctx.db
      .query("communityMembers")
      .withIndex("by_community_user", (q) =>
        q.eq("communityId", communityId).eq("userId", userId),
      )
      .unique();
    if (!target || target.status !== "active")
      fail("NOT_FOUND", "Not an active member.");

    if (promote && target.role === "member") {
      await ctx.db.patch(target._id, { role: "mod", updatedAt: Date.now() });
    } else if (!promote && target.role === "mod") {
      await ctx.db.patch(target._id, { role: "member", updatedAt: Date.now() });
    }
  },
});

// ─────────────────────── applyToJoin / review ─────────────────────

export const applyToJoin = mutation({
  args: {
    communityId: v.id("communities"),
    answersCipher: v.optional(v.string()),
    answersNonce: v.optional(v.string()),
  },
  handler: async (
    ctx,
    { communityId, answersCipher, answersNonce },
  ): Promise<{ status: "active" | "pending" }> => {
    const { user } = await requireUser(ctx);
    const c = await ctx.db.get(communityId);
    if (!c || c.archivedAt) fail("NOT_FOUND");

    const existing = await ctx.db
      .query("communityMembers")
      .withIndex("by_community_user", (q) =>
        q.eq("communityId", communityId).eq("userId", user._id),
      )
      .unique();
    if (
      existing &&
      (existing.status === "active" || existing.status === "banned")
    ) {
      fail("INVALID_INPUT", "Already a member or banned.");
    }

    if (c.minPointsToJoin && user.pointsBalance < c.minPointsToJoin) {
      fail("FORBIDDEN", `Requires at least ${c.minPointsToJoin} points.`);
    }

    const now = Date.now();

    // Public + no survey → instant join
    if (c.visibility === "public" && !c.requiresSurvey) {
      await ctx.db.insert("communityMembers", {
        communityId,
        userId: user._id,
        role: "member",
        status: "active",
        joinedAt: now,
        modPointsEarned: 0,
        updatedAt: now,
      });
      await ctx.db.patch(communityId, { memberCount: c.memberCount + 1 });
      await noteActivity(ctx, user);
      return { status: "active" };
    }

    // Otherwise: pending application
    if (c.requiresSurvey && (!answersCipher || !answersNonce)) {
      fail("INVALID_INPUT", "Survey answers required.");
    }
    const pending = await ctx.db
      .query("joinApplications")
      .withIndex("by_community_status", (q) =>
        q.eq("communityId", communityId).eq("status", "pending"),
      )
      .collect()
      .then((rows) => rows.find((r) => r.userId === user._id));
    if (pending) fail("INVALID_INPUT", "Application already pending.");

    await ctx.db.insert("joinApplications", {
      communityId,
      userId: user._id,
      answersCipher: answersCipher ?? "",
      answersNonce: answersNonce ?? "",
      status: "pending",
      createdAt: now,
    });

    // Notify owner
    await ctx.db.insert("notifications", {
      userId: c.ownerId,
      type: "mod",
      refType: "community",
      refId: communityId,
      payload: { event: "application", applicantId: user._id },
      createdAt: now,
    });

    await noteActivity(ctx, user);
    return { status: "pending" };
  },
});

export const reviewApplication = mutation({
  args: {
    applicationId: v.id("joinApplications"),
    approve: v.boolean(),
    reviewNoteCipher: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    status: "approved_pending_key" | "approved" | "rejected";
    applicantPublicKey: string | null;
    communityPublicKey: string | null;
  }> => {
    const { user } = await requireUser(ctx);
    const app = await ctx.db.get(args.applicationId);
    if (!app || app.status !== "pending")
      fail("NOT_FOUND", "Application not pending.");

    const c = await ctx.db.get(app.communityId);
    if (!c) fail("NOT_FOUND");

    // Only owner reviews applications (mods don't have the community private key yet).
    if (c.ownerId !== user._id)
      fail("FORBIDDEN", "Only the community owner can review applications.");

    const now = Date.now();

    if (!args.approve) {
      await ctx.db.patch(args.applicationId, {
        status: "rejected",
        reviewedBy: user._id,
        reviewNoteCipher: args.reviewNoteCipher,
        reviewedAt: now,
      });
      await award(ctx, {
        userId: user._id,
        amount: 1,
        idempotencyKey: `community:review:${args.applicationId}`,
        refType: "community",
        refId: app.communityId,
        memo: "application reviewed",
      });
      return {
        status: "rejected",
        applicantPublicKey: null,
        communityPublicKey: null,
      };
    }

    // Approve
    const applicant = await ctx.db.get(app.userId);
    if (!applicant) fail("NOT_FOUND");

    await ctx.db.patch(args.applicationId, {
      status: "approved",
      reviewedBy: user._id,
      reviewNoteCipher: args.reviewNoteCipher,
      reviewedAt: now,
    });

    if (c.visibility === "public") {
      // Public community: join is immediate; no key distribution needed.
      await ctx.db.insert("communityMembers", {
        communityId: app.communityId,
        userId: app.userId,
        role: "member",
        status: "active",
        joinedAt: now,
        modPointsEarned: 0,
        updatedAt: now,
      });
      await ctx.db.patch(app.communityId, { memberCount: c.memberCount + 1 });

      await award(ctx, {
        userId: user._id,
        amount: 1,
        idempotencyKey: `community:approve:${args.applicationId}`,
        refType: "community",
        refId: app.communityId,
        memo: "application approved",
      });

      await ctx.db.insert("notifications", {
        userId: app.userId,
        type: "mod",
        refType: "community",
        refId: app.communityId,
        payload: { event: "applicationApproved" },
        createdAt: now,
      });

      return {
        status: "approved",
        applicantPublicKey: applicant.publicKey ?? null,
        communityPublicKey: c.publicKey,
      };
    }

    // Private community: owner's client must now wrap CK_comm to applicant.
    // Membership enters `approved_pending_key` until distributeKeyEnvelope runs.
    await ctx.db.insert("communityMembers", {
      communityId: app.communityId,
      userId: app.userId,
      role: "member",
      status: "approved_pending_key",
      joinedAt: now,
      modPointsEarned: 0,
      updatedAt: now,
    });

    return {
      status: "approved_pending_key",
      applicantPublicKey: applicant.publicKey ?? null,
      communityPublicKey: c.publicKey,
    };
  },
});

// ──────────────────── private community key distribution ──────────

export const distributeKeyEnvelope = mutation({
  args: {
    communityId: v.id("communities"),
    userId: v.id("users"),
    wrappedKey: v.string(),
    algo: v.string(),
  },
  handler: async (
    ctx,
    { communityId, userId, wrappedKey, algo },
  ): Promise<void> => {
    const { user } = await requireUser(ctx);
    const c = await ctx.db.get(communityId);
    if (!c) fail("NOT_FOUND");
    if (c.ownerId !== user._id)
      fail("FORBIDDEN", "Only owner distributes community keys.");

    const target = await ctx.db
      .query("communityMembers")
      .withIndex("by_community_user", (q) =>
        q.eq("communityId", communityId).eq("userId", userId),
      )
      .unique();
    if (!target) fail("NOT_FOUND");
    if (target.status !== "approved_pending_key") {
      fail("INVALID_INPUT", "Membership is not awaiting a key.");
    }

    const existing = await ctx.db
      .query("keyEnvelopes")
      .withIndex("by_ref_recipient", (q) =>
        q
          .eq("refId", communityId)
          .eq("recipientType", "user")
          .eq("recipientId", userId),
      )
      .unique();
    const now = Date.now();

    if (existing) {
      await ctx.db.patch(existing._id, {
        wrappedKey,
        algo,
        keyVersion: c.keyVersion,
        createdAt: now,
      });
    } else {
      await ctx.db.insert("keyEnvelopes", {
        scope: "community",
        refId: communityId,
        recipientType: "user",
        recipientId: userId,
        wrappedKey,
        algo,
        keyVersion: c.keyVersion,
        singleUse: false,
        createdAt: now,
      });
    }

    await ctx.db.patch(target._id, { status: "active", updatedAt: now });
    await ctx.db.patch(communityId, { memberCount: c.memberCount + 1 });

    await award(ctx, {
      userId: user._id,
      amount: 1,
      idempotencyKey: `community:distribute:${communityId}:${userId}`,
      refType: "community",
      refId: communityId,
      memo: "community key distributed",
    });

    await ctx.db.insert("notifications", {
      userId,
      type: "mod",
      refType: "community",
      refId: communityId,
      payload: { event: "applicationApproved" },
      createdAt: now,
    });
  },
});

// ─────────────────────────── rotateKey ────────────────────────────

export const rotateKey = mutation({
  args: {
    communityId: v.id("communities"),
    newPublicKey: v.string(),
    newWrappedPrivateKey: v.string(),
  },
  handler: async (
    ctx,
    { communityId, newPublicKey, newWrappedPrivateKey },
  ): Promise<void> => {
    const { user } = await requireUser(ctx);
    const c = await ctx.db.get(communityId);
    if (!c) fail("NOT_FOUND");
    if (c.ownerId !== user._id)
      fail("FORBIDDEN", "Only owner can rotate keys.");

    await ctx.db.patch(communityId, {
      publicKey: newPublicKey,
      wrappedPrivateKey: newWrappedPrivateKey,
      keyVersion: c.keyVersion + 1,
      updatedAt: Date.now(),
    });

    // Mark old community-key envelopes as consumed so clients know to re-fetch.
    const envelopes = await ctx.db
      .query("keyEnvelopes")
      .withIndex("by_ref_recipient", (q) =>
        q.eq("refId", communityId).eq("recipientType", "user"),
      )
      .collect();
    for (const e of envelopes) {
      await ctx.db.patch(e._id, { keyVersion: c.keyVersion + 1 });
    }
  },
});

// ─────────────────────────── ban / leave ──────────────────────────

export const banMember = mutation({
  args: {
    communityId: v.id("communities"),
    userId: v.id("users"),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, { communityId, userId, reason }): Promise<void> => {
    const { user } = await requireUser(ctx);
    const c = await ctx.db.get(communityId);
    if (!c) fail("NOT_FOUND");

    const caller = await ctx.db
      .query("communityMembers")
      .withIndex("by_community_user", (q) =>
        q.eq("communityId", communityId).eq("userId", user._id),
      )
      .unique();
    if (
      !caller ||
      caller.status !== "active" ||
      (caller.role !== "mod" && caller.role !== "owner")
    ) {
      fail("FORBIDDEN");
    }
    if (userId === c.ownerId) fail("FORBIDDEN", "Cannot ban the owner.");

    const target = await ctx.db
      .query("communityMembers")
      .withIndex("by_community_user", (q) =>
        q.eq("communityId", communityId).eq("userId", userId),
      )
      .unique();
    if (!target) fail("NOT_FOUND");
    if (target.status === "banned") return;

    const now = Date.now();
    const wasActive = target.status === "active";

    await ctx.db.patch(target._id, {
      status: "banned",
      updatedAt: now,
    });
    if (wasActive) {
      await ctx.db.patch(communityId, {
        memberCount: Math.max(0, c.memberCount - 1),
      });
    }

    // Destroy their community key envelope — they can no longer read new content.
    const env = await ctx.db
      .query("keyEnvelopes")
      .withIndex("by_ref_recipient", (q) =>
        q
          .eq("refId", communityId)
          .eq("recipientType", "user")
          .eq("recipientId", userId),
      )
      .unique();
    if (env) await ctx.db.delete(env._id);

    await ctx.db.insert("moderationActions", {
      modId: user._id,
      communityId,
      action: "ban",
      targetType: "user",
      targetId: userId,
      reasonCipher: reason,
      pointsAwarded: 0,
      createdAt: now,
    });
  },
});

export const leave = mutation({
  args: { communityId: v.id("communities") },
  handler: async (ctx, { communityId }): Promise<void> => {
    const { user } = await requireUser(ctx);
    const c = await ctx.db.get(communityId);
    if (!c) fail("NOT_FOUND");
    if (c.ownerId === user._id)
      fail("FORBIDDEN", "Owner cannot leave; transfer ownership first.");

    const m = await ctx.db
      .query("communityMembers")
      .withIndex("by_community_user", (q) =>
        q.eq("communityId", communityId).eq("userId", user._id),
      )
      .unique();
    if (!m || m.status !== "active") return;

    await ctx.db.patch(m._id, { status: "left", updatedAt: Date.now() });
    await ctx.db.patch(communityId, {
      memberCount: Math.max(0, c.memberCount - 1),
    });

    const env = await ctx.db
      .query("keyEnvelopes")
      .withIndex("by_ref_recipient", (q) =>
        q
          .eq("refId", communityId)
          .eq("recipientType", "user")
          .eq("recipientId", user._id),
      )
      .unique();
    if (env) await ctx.db.delete(env._id);
  },
});

// ─────────────────────────────── queries ──────────────────────────

export const list = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { limit }) => {
    const rows = await ctx.db
      .query("communities")
      .order("desc")
      .take(limit ?? 50);
    return rows
      .filter((c) => !c.archivedAt)
      .map((c) => ({
        _id: c._id,
        name: c.name,
        slug: c.slug,
        description: c.description ?? null,
        visibility: c.visibility,
        requiresSurvey: c.requiresSurvey,
        memberCount: c.memberCount,
        createdAt: c.createdAt,
      }));
  },
});

export const get = query({
  args: { communityId: v.id("communities") },
  handler: async (ctx, { communityId }) => {
    const c = await ctx.db.get(communityId);
    if (!c) fail("NOT_FOUND");
    const identity = await ctx.auth.getUserIdentity();
    const userId = identity
      ? ctx.db.normalizeId("users", identity.subject)
      : null;

    let membership: MembershipState | null = null;
    if (userId) {
      const m = await ctx.db
        .query("communityMembers")
        .withIndex("by_community_user", (q) =>
          q.eq("communityId", communityId).eq("userId", userId),
        )
        .unique();
      if (m) membership = { _id: m._id, role: m.role, status: m.status };
    }

    return {
      _id: c._id,
      name: c.name,
      slug: c.slug,
      description: c.description ?? null,
      rules: c.rules ?? null,
      visibility: c.visibility,
      requiresSurvey: c.requiresSurvey,
      surveyQuestions: c.surveyQuestions ?? null,
      minPointsToJoin: c.minPointsToJoin ?? null,
      ownerId: c.ownerId,
      publicKey: c.publicKey,
      keyVersion: c.keyVersion,
      memberCount: c.memberCount,
      createdAt: c.createdAt,
      membership,
    };
  },
});

export const getKeyEnvelope = query({
  args: { communityId: v.id("communities") },
  handler: async (ctx, { communityId }) => {
    const { user } = await requireUser(ctx);
    const env = await ctx.db
      .query("keyEnvelopes")
      .withIndex("by_ref_recipient", (q) =>
        q
          .eq("refId", communityId)
          .eq("recipientType", "user")
          .eq("recipientId", user._id),
      )
      .unique();
    if (!env) return null;
    return {
      wrappedKey: env.wrappedKey,
      algo: env.algo,
      keyVersion: env.keyVersion,
    };
  },
});

export const listApplications = query({
  args: { communityId: v.id("communities"), limit: v.optional(v.number()) },
  handler: async (ctx, { communityId, limit }) => {
    const { user } = await requireUser(ctx);
    const c = await ctx.db.get(communityId);
    if (!c) fail("NOT_FOUND");
    if (c.ownerId !== user._id) fail("FORBIDDEN");

    const apps = await ctx.db
      .query("joinApplications")
      .withIndex("by_community_status", (q) =>
        q.eq("communityId", communityId).eq("status", "pending"),
      )
      .order("desc")
      .take(limit ?? 50);

    return apps.map((a) => ({
      _id: a._id,
      userId: a.userId,
      answersCipher: a.answersCipher,
      answersNonce: a.answersNonce,
      createdAt: a.createdAt,
    }));
  },
});

export const listMembers = query({
  args: { communityId: v.id("communities"), limit: v.optional(v.number()) },
  handler: async (ctx, { communityId, limit }) => {
    const rows = await ctx.db
      .query("communityMembers")
      .withIndex("by_community_role", (q) =>
        q
          .eq("communityId", communityId)
          .eq("role", "member")
          .eq("status", "active"),
      )
      .order("desc")
      .take(limit ?? 50);
    return rows.map((m) => ({ userId: m.userId, joinedAt: m.joinedAt }));
  },
});

// ────────────────────────── wrapper for tests ─────────────────────
// Never called by the app; kept as a shape-only export so internal refs resolve.
export const _types = {
  state: (m: MembershipState) => m,
  community: (c: CommunityRow) => c,
};
