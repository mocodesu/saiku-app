"use node";

import { createHash } from "node:crypto";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

async function sendEmail(to: string, subject: string, html: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to, subject, html }),
  });
  if (!res.ok) throw new Error(`email ${res.status}`);
  return (await res.json()) as { id: string };
}

type DueUser = {
  userId: any;
  email: string;
  handle: string;
  stage: number;
  lastActiveAt: number;
};

type DueDeletion = {
  _id: any;
  userId: any;
};

export const runDailyCheck = internalAction({
  args: {},
  handler: async (ctx): Promise<{ processed: number }> => {
    const now = Date.now();
    const due: DueUser[] = await ctx.runQuery(internal.inactivityDb.findDue, {
      now,
    });

    for (const u of due) {
      const stage: number = u.stage;
      const subject = [
        "Your Vault account will be archived",
        "Second notice: your Vault account is inactive",
        "Final notice: your Vault account will be deleted",
        "Your Vault account is scheduled for deletion",
      ][Math.min(stage, 3)];

      let status: "sent" | "failed" = "failed";
      let providerId: string | undefined;
      try {
        const sent = await sendEmail(
          u.email,
          subject,
          `<p>Your anonymous Vault account <b>${u.handle}</b> has been inactive since ${new Date(u.lastActiveAt).toUTCString()}.</p>
           <p>Sign in within 30 days to keep it. After the final notice, the account and all encrypted content are permanently destroyed — recovery is impossible.</p>`,
        );
        status = "sent";
        providerId = sent.id;
      } catch {
        // recorded as failed, retried next run
      }

      await ctx.runMutation(internal.inactivityDb.advanceStage, {
        userId: u.userId,
        stage,
        sentAt: now,
        status,
        providerId,
        emailHash: createHash("sha256").update(u.email).digest("hex"),
      });
    }

    return { processed: due.length };
  },
});

export const executeDueDeletions = internalAction({
  args: {},
  handler: async (ctx): Promise<{ executed: number }> => {
    const due: DueDeletion[] = await ctx.runQuery(
      internal.inactivityDb.dueDeletions,
      { now: Date.now() },
    );
    for (const r of due) {
      await ctx.runMutation(internal.inactivityDb.executeDeletion, {
        userId: r.userId,
        requestId: r._id,
      });
    }
    return { executed: due.length };
  },
});
