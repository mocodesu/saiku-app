import { internalMutation } from "./_generated/server";

export const cleanup = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();

    // Expired sessions
    const expiredSessions = await ctx.db
      .query("sessions")
      .withIndex("by_expiresAt", (q) => q.lte("expiresAt", now))
      .take(200);
    for (const s of expiredSessions) await ctx.db.delete(s._id);

    // Rate-limit windows older than 24h
    const cutoff = now - 24 * 3600 * 1000;
    const limits = await ctx.db.query("rateLimits").collect();
    for (const l of limits) {
      if (l.windowStart < cutoff) await ctx.db.delete(l._id);
    }

    return { deletedSessions: expiredSessions.length };
  },
});

export const reconcileLedger = internalMutation({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").collect();
    let mismatches = 0;

    for (const u of users) {
      if (u.deletedAt) continue;
      const entries = await ctx.db
        .query("ledgerEntries")
        .withIndex("by_account_createdAt", (q) =>
          q.eq("accountType", "user").eq("accountId", u._id),
        )
        .collect();
      const ledgerSum = entries.reduce((sum, e) => sum + e.amount, 0);
      if (ledgerSum !== u.pointsBalance) {
        mismatches++;
        await ctx.db.insert("securityEvents", {
          userId: u._id,
          type: "tamperDetected",
          severity: "critical",
          metadata: { cached: u.pointsBalance, ledger: ledgerSum },
          createdAt: Date.now(),
        });
      }
    }

    return { checked: users.length, mismatches };
  },
});
export const cleanupEnvelopes = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 7 * 24 * 3600 * 1000;
    // Consumed single-use envelopes older than 7 days
    const stale = await ctx.db
      .query("keyEnvelopes")
      .collect()
      .then((rows) =>
        rows.filter(
          (e) => e.singleUse && e.consumedAt && e.consumedAt < cutoff,
        ),
      );
    for (const e of stale) await ctx.db.delete(e._id);

    // Orphaned envelopes whose post no longer exists — flag but don't delete
    let orphans = 0;
    for (const e of await ctx.db.query("keyEnvelopes").collect()) {
      if (e.scope !== "post") continue;
      const postId = ctx.db.normalizeId("posts", e.refId);
      if (!postId) continue;
      const post = await ctx.db.get(postId);
      if (!post) {
        orphans++;
        await ctx.db.insert("securityEvents", {
          type: "tamperDetected",
          severity: "critical",
          metadata: { reason: "orphanedEnvelope", refId: e.refId },
          createdAt: Date.now(),
        });
      }
    }

    return { deleted: stale.length, orphans };
  },
});
