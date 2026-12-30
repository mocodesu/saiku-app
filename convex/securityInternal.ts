import { internalMutation } from "./_generated/server";

export const runAnomalyScan = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let flagged = 0;

    // 1) Same device signed into more than one active user
    const devices = await ctx.db.query("devices").collect();
    const activeDevices = devices.filter((d) => !d.revokedAt);
    const byDevice = new Map<string, Set<string>>();
    for (const d of activeDevices) {
      if (!byDevice.has(d.deviceId)) byDevice.set(d.deviceId, new Set());
      byDevice.get(d.deviceId)!.add(d.userId as unknown as string);
    }

    for (const [deviceId, userIds] of byDevice) {
      if (userIds.size > 1) {
        for (const uid of userIds) {
          await ctx.db.insert("securityEvents", {
            userId: uid as any,
            type: "sybilSignal",
            severity: "warn",
            metadata: {
              reason: "sharedDevice",
              deviceId,
              siblingCount: userIds.size - 1,
            },
            createdAt: now,
          });
        }
        flagged++;
      }
    }

    return { flagged };
  },
});
