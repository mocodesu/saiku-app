import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.daily(
  "inactivity",
  { hourUTC: 3, minuteUTC: 0 },
  internal.inactivity.runDailyCheck,
);

crons.interval(
  "deletions",
  { hours: 1 },
  internal.inactivity.executeDueDeletions,
);

crons.interval("sessionCleanup", { hours: 1 }, internal.maintenance.cleanup);

crons.daily(
  "reconcile",
  { hourUTC: 4, minuteUTC: 0 },
  internal.maintenance.reconcileLedger,
);

crons.daily(
  "anomalyScan",
  { hourUTC: 5, minuteUTC: 0 },
  internal.securityInternal.runAnomalyScan,
);

crons.weekly(
  "envelopeCleanup",
  { dayOfWeek: "sunday", hourUTC: 6, minuteUTC: 0 },
  internal.maintenance.cleanupEnvelopes,
);

export default crons;
