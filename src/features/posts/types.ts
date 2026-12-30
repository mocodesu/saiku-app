import type { Id } from "@/convex/_generated/dataModel";

export type FeedPost = {
  _id: Id<"posts">;
  kind: "confession" | "riskyText" | "gossip" | "lead" | "discussion";
  visibility: "public" | "community" | "locked";
  communityId: Id<"communities"> | null;
  authorId: Id<"users">;
  authorHandle: string;
  avatarSeed: string;
  isAuthor: boolean;
  bodyCipher?: string;
  bodyNonce?: string;
  algo?: string;
  aad?: string;
  envelope: { wrappedKey: string; algo: string } | null;
  isLocked: boolean;
  locked: boolean;
  price: number | null;
  matureFlag: boolean;
  voteScore: number;
  commentCount: number;
  unlockCount: number;
  createdAt: number;
  myVote: 1 | -1 | null;
};
