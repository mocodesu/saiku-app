import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireRole, requireUser } from "./lib/authz";
import { consume } from "./lib/ratelimit";

const ALLOWED_METADATA_KEYS = new Set([
  "reason",
  "deviceId",
  "targetType",
  "accountAgeHours",
  "siblingCount",
  "attempts",
  "platform",
  "route",
]);

function sanitizeMetadata(
  meta: unknown,
): Record<string, string | number | boolean> {
  if (!meta || typeof meta !== "object") return {};
  const out: Record<string, string | number | boolean> = {};
  for (const [k, val] of Object.entries(meta as Record<string, unknown>)) {
    if (!ALLOWED_METADATA_KEYS.has(k)) continue;
    if (typeof val === "string" && val.length <= 128) out[k] = val;
    else if (typeof val === "number") out[k] = val;
    else if (typeof val === "boolean") out[k] = val;
  }
  return out;
}

export const logEvent = mutation({
  args: {
    type: v.union(
      v.literal("screenshotAttempt"),
      v.literal("screenRecording"),
      v.literal("rootOrJailbreak"),
      v.literal("suspiciousLogin"),
      v.literal("rateLimitHit"),
      v.literal("invalidAuth"),
      v.literal("tamperDetected"),
      v.literal("keyEnvelopeMismatch"),
      v.literal("backgroundBlurMissing"),
    ),
    metadata: v.optional(v.any()),
  },
  handler: async (ctx, args): Promise<void> => {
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
      `securityLog:${user._id}`,
      limits.securityLogsPerMinute ?? 60,
      60_000,
    );

    await ctx.db.insert("securityEvents", {
      userId: user._id,
      type: args.type,
      severity:
        args.type === "screenshotAttempt" || args.type === "screenRecording"
          ? "critical"
          : "warn",
      metadata: sanitizeMetadata(args.metadata),
      createdAt: Date.now(),
    });
  },
});

export const listEvents = query({
  args: {
    severity: v.optional(
      v.union(v.literal("info"), v.literal("warn"), v.literal("critical")),
    ),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, { severity, limit }) => {
    await requireRole(ctx, "security");
    const rows = severity
      ? await ctx.db
          .query("securityEvents")
          .withIndex("by_severity_createdAt", (q) => q.eq("severity", severity))
          .order("desc")
          .take(limit ?? 100)
      : await ctx.db
          .query("securityEvents")
          .order("desc")
          .take(limit ?? 100);

    return rows.map((e) => ({
      _id: e._id,
      userId: e.userId ?? null,
      type: e.type,
      severity: e.severity,
      metadata: e.metadata ?? {},
      createdAt: e.createdAt,
    }));
  },
});
