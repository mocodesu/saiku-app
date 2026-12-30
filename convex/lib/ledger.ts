import { Id } from "../_generated/dataModel";
import { MutationCtx } from "../_generated/server";
import { fail } from "./errors";

export type Entry = {
  accountType: "user" | "system";
  accountId: string; // userId | "treasury" | "rewardPool" | "modPool"
  amount: number; // signed integer
};

export type TxInput = {
  type:
    | "unlock"
    | "unlockFee"
    | "reward"
    | "modPayout"
    | "daily"
    | "refund"
    | "genesis"
    | "adjustment";
  entries: Entry[];
  idempotencyKey: string;
  initiatorId?: Id<"users">;
  refType?: string;
  refId?: string;
  memo?: string;
};

/** The ONLY function permitted to change users.pointsBalance. */
export async function applyTransaction(ctx: MutationCtx, input: TxInput) {
  // 1. invariants
  let sum = 0;
  for (const e of input.entries) {
    if (!Number.isInteger(e.amount))
      fail("LEDGER_IMBALANCE", "non-integer amount");
    sum += e.amount;
  }
  if (sum !== 0) fail("LEDGER_IMBALANCE", `sum=${sum}`);
  if (input.entries.length < 2) fail("LEDGER_IMBALANCE", "need >= 2 entries");

  // 2. idempotency (mutations are serializable → safe)
  const existing = await ctx.db
    .query("ledgerTransactions")
    .withIndex("by_idempotencyKey", (q) =>
      q.eq("idempotencyKey", input.idempotencyKey),
    )
    .unique();
  if (existing) return existing._id;

  // 3. header
  const now = Date.now();
  const txId = await ctx.db.insert("ledgerTransactions", {
    type: input.type,
    initiatorId: input.initiatorId,
    refType: input.refType,
    refId: input.refId,
    memo: input.memo,
    idempotencyKey: input.idempotencyKey,
    createdAt: now,
  });

  // 4. entries + balance application
  for (const e of input.entries) {
    let balanceAfter: number | undefined;
    if (e.accountType === "user") {
      const uid = ctx.db.normalizeId("users", e.accountId);
      if (!uid) fail("LEDGER_IMBALANCE", "bad account id");
      const user = await ctx.db.get(uid);
      if (!user) fail("LEDGER_IMBALANCE", "unknown account");
      const next = user.pointsBalance + e.amount;
      if (next < 0)
        fail("INSUFFICIENT_POINTS", undefined, {
          required: -e.amount,
          available: user.pointsBalance,
        });
      await ctx.db.patch(uid, { pointsBalance: next });
      balanceAfter = next;
    }
    await ctx.db.insert("ledgerEntries", {
      transactionId: txId,
      accountType: e.accountType,
      accountId: e.accountId,
      amount: e.amount,
      balanceAfter,
      createdAt: now,
    });
  }
  return txId;
}

/** Capped reward award. Returns true if awarded. */
export async function award(
  ctx: MutationCtx,
  args: {
    userId: Id<"users">;
    amount: number;
    idempotencyKey: string;
    refType?: string;
    refId?: string;
    memo?: string;
    dailyCap?: number;
  },
): Promise<boolean> {
  if (args.amount <= 0) return false;

  if (args.dailyCap) {
    const user = await ctx.db.get(args.userId);
    if (!user) return false;
    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    const entries = await ctx.db
      .query("ledgerEntries")
      .withIndex("by_account_createdAt", (q) =>
        q
          .eq("accountType", "user")
          .eq("accountId", args.userId)
          .gte("createdAt", dayStart.getTime()),
      )
      .collect();
    const earnedToday = entries
      .filter((e) => e.amount > 0)
      .reduce((s, e) => s + e.amount, 0);
    if (earnedToday >= args.dailyCap) return false;
    args.amount = Math.min(args.amount, args.dailyCap - earnedToday);
  }

  await applyTransaction(ctx, {
    type: "reward",
    entries: [
      { accountType: "system", accountId: "rewardPool", amount: -args.amount },
      { accountType: "user", accountId: args.userId, amount: args.amount },
    ],
    idempotencyKey: args.idempotencyKey,
    refType: args.refType,
    refId: args.refId,
    memo: args.memo,
  });
  return true;
}
