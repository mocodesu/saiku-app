import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const postKind = v.union(
  v.literal("confession"),
  v.literal("riskyText"),
  v.literal("gossip"),
  v.literal("lead"),
  v.literal("discussion"),
);

export default defineSchema({
  users: defineTable({
    email: v.string(),
    emailVerified: v.boolean(),
    passwordHash: v.string(),
    passwordAlgo: v.string(),
    failedLoginCount: v.number(),
    lockedUntil: v.optional(v.number()),
    status: v.union(
      v.literal("active"),
      v.literal("warned1"),
      v.literal("warned2"),
      v.literal("warned3"),
      v.literal("pendingDeletion"),
      v.literal("deleted"),
    ),
    systemRole: v.union(
      v.literal("user"),
      v.literal("security"),
      v.literal("admin"),
    ),
    handle: v.string(),
    avatarSeed: v.string(),
    publicKey: v.optional(v.string()),
    wrappedMasterKey: v.optional(v.string()),
    wrappedPrivateKey: v.optional(v.string()),
    kdfParams: v.optional(
      v.object({
        algo: v.string(),
        salt: v.string(),
        memKiB: v.number(),
        iterations: v.number(),
        parallelism: v.number(),
      }),
    ),
    keyVersion: v.number(),
    pointsBalance: v.number(),
    settings: v.object({
      matureContent: v.boolean(),
      safeSearch: v.boolean(),
      pushEnabled: v.boolean(),
    }),
    createdAt: v.number(),
    lastActiveAt: v.number(),
    lastLoginAt: v.optional(v.number()),
    inactivityStage: v.number(),
    nextInactivityAt: v.optional(v.number()),
    deletedAt: v.optional(v.number()),
  })
    .index("by_email", ["email"])
    .index("by_handle", ["handle"])
    .index("by_inactivity", ["inactivityStage", "nextInactivityAt"])
    .index("by_lastActiveAt", ["lastActiveAt"])
    .index("by_nextInactivityAt", ["nextInactivityAt"]), // ← NEW

  devices: defineTable({
    userId: v.id("users"),
    deviceId: v.string(),
    publicKey: v.string(),
    wrappedMasterKey: v.string(),
    platform: v.string(),
    lastSeenAt: v.number(),
    revokedAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_deviceId", ["deviceId"]),

  sessions: defineTable({
    userId: v.id("users"),
    tokenHash: v.string(),
    deviceId: v.optional(v.string()),
    ipHash: v.optional(v.string()),
    createdAt: v.number(),
    lastUsedAt: v.number(),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
    revokeReason: v.optional(v.string()),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_user", ["userId"])
    .index("by_expiresAt", ["expiresAt"]),

  verificationTokens: defineTable({
    userId: v.id("users"),
    kind: v.union(v.literal("emailVerify"), v.literal("passwordReset")),
    tokenHash: v.string(),
    expiresAt: v.number(),
    usedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_user_kind", ["userId", "kind"]),

  recoveryBundles: defineTable({
    userId: v.id("users"),
    wrappedMasterKey: v.string(),
    recoverySalt: v.string(),
    kdfParams: v.object({
      algo: v.string(),
      memKiB: v.number(),
      iterations: v.number(),
      parallelism: v.number(),
    }),
    keyVersion: v.number(),
    createdAt: v.number(),
  }).index("by_user", ["userId"]),

  authAttempts: defineTable({
    email: v.string(),
    userId: v.optional(v.id("users")),
    success: v.boolean(),
    reason: v.optional(v.string()),
    ipHash: v.optional(v.string()),
    deviceId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_email_createdAt", ["email", "createdAt"])
    .index("by_user_createdAt", ["userId", "createdAt"])
    .index("by_ip_createdAt", ["ipHash", "createdAt"]),

  rateLimits: defineTable({
    key: v.string(),
    windowStart: v.number(),
    count: v.number(),
    blockedUntil: v.optional(v.number()),
  }).index("by_key", ["key"]),

  // ── key envelopes: ciphertext of a content key, wrapped to a recipient ──
  keyEnvelopes: defineTable({
    scope: v.union(
      v.literal("post"),
      v.literal("community"),
      v.literal("application"),
    ),
    refId: v.string(),
    recipientType: v.union(
      v.literal("user"), // wrapped to a specific user's X25519 pubkey
      v.literal("communityKey"), // wrapped with CK_comm (any member can open)
      v.literal("communityPublic"), // wrapped to community X25519 pubkey (applicants)
      v.literal("custodian"), // locked-post escrow
      v.literal("public"), // obfuscation key — NOT E2E (decision #5)
    ),
    recipientId: v.optional(v.string()),
    wrappedKey: v.string(),
    algo: v.string(),
    keyVersion: v.number(),
    singleUse: v.boolean(),
    consumedAt: v.optional(v.number()),
    consumedBy: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_ref_recipient", ["refId", "recipientType", "recipientId"])
    .index("by_recipient", ["recipientType", "recipientId"]),

  communities: defineTable({
    name: v.string(),
    slug: v.string(),
    description: v.optional(v.string()), // ← NEW (plaintext)
    rules: v.optional(v.string()), // ← NEW (plaintext)
    descriptionCipher: v.optional(v.string()), // keep for future
    rulesCipher: v.optional(v.string()), // keep for future
    ownerId: v.id("users"),
    visibility: v.union(v.literal("public"), v.literal("private")),
    requiresSurvey: v.boolean(),
    surveyQuestions: v.optional(
      v.array(
        v.object({
          id: v.string(),
          prompt: v.string(),
          kind: v.union(v.literal("text"), v.literal("choice")),
          choices: v.optional(v.array(v.string())),
          required: v.boolean(),
        }),
      ),
    ),
    minPointsToJoin: v.optional(v.number()),
    publicKey: v.string(),
    wrappedPrivateKey: v.string(),
    keyVersion: v.number(),
    memberCount: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
    archivedAt: v.optional(v.number()),
  })
    .index("by_slug", ["slug"])
    .index("by_owner", ["ownerId"]),

  communityMembers: defineTable({
    communityId: v.id("communities"),
    userId: v.id("users"),
    role: v.union(v.literal("owner"), v.literal("mod"), v.literal("member")),
    status: v.union(
      v.literal("active"),
      v.literal("banned"),
      v.literal("left"),
      v.literal("approved_pending_key"),
    ),
    joinedAt: v.number(),
    modPointsEarned: v.number(),
    updatedAt: v.number(),
  })
    .index("by_community_user", ["communityId", "userId"])
    .index("by_user", ["userId"])
    .index("by_community_role", ["communityId", "role", "status"]),

  joinApplications: defineTable({
    communityId: v.id("communities"),
    userId: v.id("users"),
    answersCipher: v.string(),
    answersNonce: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected"),
    ),
    reviewedBy: v.optional(v.id("users")),
    reviewNoteCipher: v.optional(v.string()),
    createdAt: v.number(),
    reviewedAt: v.optional(v.number()),
  })
    .index("by_community_status", ["communityId", "status", "createdAt"])
    .index("by_user", ["userId"]),

  posts: defineTable({
    authorId: v.id("users"),
    communityId: v.optional(v.id("communities")),
    kind: postKind,
    visibility: v.union(
      v.literal("public"),
      v.literal("community"),
      v.literal("locked"),
    ),
    titleCipher: v.optional(v.string()),
    bodyCipher: v.string(),
    bodyNonce: v.string(),
    algo: v.string(),
    aad: v.string(),
    isLocked: v.boolean(),
    price: v.optional(v.number()),
    matureFlag: v.boolean(),
    clientClaimedLinkFree: v.boolean(),
    idempotencyKey: v.optional(v.string()),
    status: v.union(
      v.literal("published"),
      v.literal("removed"),
      v.literal("deleted"),
    ),
    removedBy: v.optional(v.id("users")),
    removeReasonCipher: v.optional(v.string()),
    voteScore: v.number(),
    commentCount: v.number(),
    unlockCount: v.number(),
    reportCount: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
    deletedAt: v.optional(v.number()),
  })
    .index("by_community_createdAt", ["communityId", "status", "createdAt"])
    .index("by_community_score", ["communityId", "status", "voteScore"])
    .index("by_status_createdAt", ["status", "createdAt"])
    .index("by_author_createdAt", ["authorId", "createdAt"])
    .index("by_author_idempotencyKey", ["authorId", "idempotencyKey"])
    .index("by_visibility_createdAt", ["visibility", "status", "createdAt"])
    .index("by_visibility_status_score", ["visibility", "status", "voteScore"])
    .index("by_locked", ["isLocked", "status"]),

  unlocks: defineTable({
    userId: v.id("users"),
    postId: v.id("posts"),
    authorId: v.id("users"),
    pricePaid: v.number(),
    transactionId: v.id("ledgerTransactions"),
    envelopeId: v.id("keyEnvelopes"),
    idempotencyKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_user_post", ["userId", "postId"])
    .index("by_post", ["postId"])
    .index("by_user_createdAt", ["userId", "createdAt"]),

  unlockReservations: defineTable({
    userId: v.id("users"),
    postId: v.id("posts"),
    wrappedKey: v.string(),
    algo: v.string(),
    expiresAt: v.number(),
    consumedAt: v.optional(v.number()),
  }).index("by_user_post", ["userId", "postId"]),

  comments: defineTable({
    postId: v.id("posts"),
    authorId: v.id("users"),
    parentId: v.optional(v.id("comments")),
    bodyCipher: v.string(),
    bodyNonce: v.string(),
    algo: v.string(),
    aad: v.string(),
    status: v.union(
      v.literal("published"),
      v.literal("removed"),
      v.literal("deleted"),
    ),
    voteScore: v.number(),
    createdAt: v.number(),
    deletedAt: v.optional(v.number()),
  })
    .index("by_post_createdAt", ["postId", "status", "createdAt"])
    .index("by_author", ["authorId"]),

  votes: defineTable({
    userId: v.id("users"),
    targetType: v.union(v.literal("post"), v.literal("comment")),
    targetId: v.string(),
    value: v.union(v.literal(1), v.literal(-1)),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_target", ["targetType", "targetId"])
    .index("by_user_target", ["userId", "targetType", "targetId"]),

  ledgerTransactions: defineTable({
    type: v.union(
      v.literal("unlock"),
      v.literal("unlockFee"),
      v.literal("reward"),
      v.literal("modPayout"),
      v.literal("daily"),
      v.literal("refund"),
      v.literal("genesis"),
      v.literal("adjustment"),
    ),
    initiatorId: v.optional(v.id("users")),
    refType: v.optional(v.string()),
    refId: v.optional(v.string()),
    memo: v.optional(v.string()),
    idempotencyKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_idempotencyKey", ["idempotencyKey"])
    .index("by_ref", ["refType", "refId"]),

  ledgerEntries: defineTable({
    transactionId: v.id("ledgerTransactions"),
    accountType: v.union(v.literal("user"), v.literal("system")),
    accountId: v.string(),
    amount: v.number(),
    balanceAfter: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_account_createdAt", ["accountType", "accountId", "createdAt"])
    .index("by_transaction", ["transactionId"]),

  dailyClaims: defineTable({
    userId: v.id("users"),
    day: v.string(),
    points: v.number(),
    claimedAt: v.number(),
  }).index("by_user_day", ["userId", "day"]),

  reports: defineTable({
    reporterId: v.id("users"),
    targetType: v.union(
      v.literal("post"),
      v.literal("comment"),
      v.literal("user"),
      v.literal("community"),
    ),
    targetId: v.string(),
    communityId: v.optional(v.id("communities")),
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
    status: v.union(
      v.literal("open"),
      v.literal("triaged"),
      v.literal("resolved"),
      v.literal("dismissed"),
    ),
    assignedModId: v.optional(v.id("users")),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
    resolution: v.optional(v.string()),
  })
    .index("by_status_createdAt", ["status", "createdAt"])
    .index("by_target", ["targetType", "targetId"])
    .index("by_community_status", ["communityId", "status", "createdAt"])
    .index("by_assigned", ["assignedModId", "status"]),

  moderationActions: defineTable({
    modId: v.id("users"),
    communityId: v.optional(v.id("communities")),
    action: v.union(
      v.literal("removePost"),
      v.literal("removeComment"),
      v.literal("ban"),
      v.literal("unban"),
      v.literal("approveApplication"),
      v.literal("rejectApplication"),
      v.literal("dismissReport"),
      v.literal("warn"),
    ),
    targetType: v.string(),
    targetId: v.string(),
    reportId: v.optional(v.id("reports")),
    reasonCipher: v.optional(v.string()),
    pointsAwarded: v.number(),
    createdAt: v.number(),
  })
    .index("by_mod_createdAt", ["modId", "createdAt"])
    .index("by_target", ["targetType", "targetId"])
    .index("by_community_createdAt", ["communityId", "createdAt"]),

  securityEvents: defineTable({
    userId: v.optional(v.id("users")),
    type: v.union(
      v.literal("screenshotAttempt"),
      v.literal("screenRecording"),
      v.literal("rootOrJailbreak"),
      v.literal("suspiciousLogin"),
      v.literal("rateLimitHit"),
      v.literal("lockout"),
      v.literal("invalidAuth"),
      v.literal("tamperDetected"),
      v.literal("linkAttempt"),
      v.literal("sybilSignal"),
      v.literal("keyEnvelopeMismatch"),
      v.literal("backgroundBlurMissing"),
      // reserved for roadmap (decision #16)
      v.literal("cameraDetected"),
      v.literal("gazeAway"),
    ),
    severity: v.union(
      v.literal("info"),
      v.literal("warn"),
      v.literal("critical"),
    ),
    metadata: v.optional(v.any()),
    ipHash: v.optional(v.string()),
    deviceId: v.optional(v.string()),
    createdAt: v.number(),
    reviewedBy: v.optional(v.id("users")),
    reviewedAt: v.optional(v.number()),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_user_createdAt", ["userId", "createdAt"])
    .index("by_severity_createdAt", ["severity", "createdAt"])
    .index("by_type_createdAt", ["type", "createdAt"]),

  inactivityWarnings: defineTable({
    userId: v.id("users"),
    stage: v.number(),
    sentAt: v.number(),
    emailHash: v.string(),
    deliveryStatus: v.union(
      v.literal("queued"),
      v.literal("sent"),
      v.literal("failed"),
    ),
    providerId: v.optional(v.string()),
  }).index("by_user", ["userId"]),

  deletionRequests: defineTable({
    userId: v.id("users"),
    requestedAt: v.number(),
    reason: v.union(
      v.literal("inactivity"),
      v.literal("userRequest"),
      v.literal("security"),
    ),
    executeAt: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("executed"),
      v.literal("cancelled"),
    ),
    executedAt: v.optional(v.number()),
    cryptoShreddedAt: v.optional(v.number()),
    notes: v.optional(v.string()),
  })
    .index("by_status_executeAt", ["status", "executeAt"])
    .index("by_user", ["userId"]),

  notifications: defineTable({
    userId: v.id("users"),
    type: v.union(
      v.literal("unlock"),
      v.literal("comment"),
      v.literal("vote"),
      v.literal("mod"),
      v.literal("system"),
      v.literal("security"),
    ),
    refType: v.optional(v.string()),
    refId: v.optional(v.string()),
    payload: v.optional(v.any()),
    readAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_user_createdAt", ["userId", "createdAt"]),

  config: defineTable({
    key: v.string(),
    value: v.any(),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),
});
