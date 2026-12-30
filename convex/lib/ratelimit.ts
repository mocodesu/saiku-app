import { MutationCtx } from "../_generated/server";
import { fail } from "./errors";

export async function consume(
  ctx: MutationCtx,
  key: string,
  limit: number,
  windowMs: number,
  blockMs?: number,
): Promise<void> {
  const now = Date.now();
  const row = await ctx.db
    .query("rateLimits")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();

  if (!row) {
    await ctx.db.insert("rateLimits", { key, windowStart: now, count: 1 });
    return;
  }
  if (row.blockedUntil && row.blockedUntil > now) {
    fail("RATE_LIMITED", "Too many requests", {
      retryAfterMs: row.blockedUntil - now,
    });
  }
  if (now - row.windowStart >= windowMs) {
    await ctx.db.patch(row._id, {
      windowStart: now,
      count: 1,
      blockedUntil: undefined,
    });
    return;
  }
  const count = row.count + 1;
  if (count > limit) {
    await ctx.db.patch(row._id, {
      count,
      blockedUntil: blockMs ? now + blockMs : now + windowMs,
    });
    fail("RATE_LIMITED", "Too many requests", {
      retryAfterMs: blockMs ?? windowMs,
    });
  }
  await ctx.db.patch(row._id, { count });
}
