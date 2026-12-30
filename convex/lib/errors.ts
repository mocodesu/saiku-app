import { ConvexError } from "convex/values";

export type ErrCode =
  | "UNAUTHENTICATED"
  | "SESSION_REVOKED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "RATE_LIMITED"
  | "LOCKED_OUT"
  | "INSUFFICIENT_POINTS"
  | "LEDGER_IMBALANCE"
  | "EMAIL_TAKEN"
  | "HANDLE_TAKEN"
  | "LINK_NOT_ALLOWED"
  | "ALREADY_UNLOCKED"
  | "OWN_POST"
  | "IMMUTABLE"
  | "CUSTODIAN_UNAVAILABLE";

export function fail(
  code: ErrCode,
  message?: string,
  extra?: Record<string, unknown>,
): never {
  throw new ConvexError({ code, message: message ?? code, ...(extra ?? {}) });
}
