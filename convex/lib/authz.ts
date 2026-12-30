import { Doc, Id } from "../_generated/dataModel";
import { MutationCtx, QueryCtx } from "../_generated/server";
import { fail } from "./errors";

type Ctx = QueryCtx | MutationCtx;

export type Authed = {
  user: Doc<"users">;
  userId: Id<"users">;
  sessionId: Id<"sessions"> | null;
};

export async function requireUser(ctx: Ctx): Promise<Authed> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) fail("UNAUTHENTICATED");

  const userId = ctx.db.normalizeId("users", identity.subject);
  if (!userId) fail("UNAUTHENTICATED");

  const user = await ctx.db.get(userId);
  if (!user || user.deletedAt) fail("UNAUTHENTICATED");

  // session revocation check (custom claim `sid`)
  const sidRaw = (identity as unknown as { sid?: string }).sid;
  let sessionId: Id<"sessions"> | null = null;
  if (sidRaw) {
    const sid = ctx.db.normalizeId("sessions", sidRaw);
    if (!sid) fail("SESSION_REVOKED");
    const session = await ctx.db.get(sid);
    if (!session || session.revokedAt || session.expiresAt < Date.now())
      fail("SESSION_REVOKED");
    sessionId = sid;
  }

  return { user, userId, sessionId };
}

export async function requireRole(
  ctx: Ctx,
  role: "security" | "admin",
): Promise<Authed> {
  const authed = await requireUser(ctx);
  const ok =
    role === "admin"
      ? authed.user.systemRole === "admin"
      : authed.user.systemRole === "security" ||
        authed.user.systemRole === "admin";
  if (!ok) fail("FORBIDDEN");
  return authed;
}

/** Throttled activity heartbeat — mutations only. Clears the inactivity clock. */
export async function noteActivity(ctx: MutationCtx, user: Doc<"users">) {
  const now = Date.now();
  if (now - user.lastActiveAt < 24 * 3600 * 1000 && user.inactivityStage === 0)
    return;
  await ctx.db.patch(user._id, {
    lastActiveAt: now,
    inactivityStage: 0,
    nextInactivityAt: undefined,
  });
}
