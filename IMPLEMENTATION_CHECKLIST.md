# Vault Implementation Checklist

## Phase 0 - Complete

- [x] Inspect the current repository.
- [x] Identify the existing Expo / Convex project and scaffolding.
- [x] Verify the installed Expo SDK and package compatibility.
- [x] Identify authentication conflicts.
- [x] Define the public / private / community / ledger visibility model.
- [x] Define locked-content key release and recovery strategy.
- [x] Define ledger invariants and idempotency.
- [x] Define folder structure and delivery phases.
- [x] Obtain approval for the architecture and major implementation choices.

## Phase 1 - Foundation

- [x] Repair baseline TypeScript and dependency compatibility.
- [x] Install and configure React Native Unistyles 3.9.2.
- [x] Replace the starter screen with the app shell.
- [x] Configure a complete Convex provider.
- [x] Establish route groups and protected routing.
- [x] Add design tokens and reusable UI primitives.
- [x] Fix Expo native identifiers and EAS configuration.
- [x] Run typecheck, lint, and a mobile smoke test.

## Phase 2 - Authentication

- [x] Implement the custom email/password UI.
- [x] Integrate access and refresh session storage.
- [x] Implement session refresh and logout.
- [x] Implement email verification and password reset.
- [x] Generate and persist anonymous identity defaults.
- [x] Complete key-bundle enrollment.
- [x] Add lockout, rate-limit, and auth event behavior.
- [ ] Test auth success, failure, revocation, and recovery paths.

## Phase 3 - Social

- [x] Build latest and trending feeds.
- [ ] Build community feeds.
- [x] Add encrypted post creation and pagination.
- [x] Implement post details and anonymous identities.
- [x] Implement reversible post/comment votes.
- [x] Implement nested comments and replies.
- [ ] Implement reporting and saving.
- [x] Add loading, empty, and feed-error states.
- [ ] Add offline and rollback states.
- [ ] Test create, feed decryption, details, comments/replies, and vote/unvote end to end.

## Phase 4 - Points

- [ ] Add genesis and configurable reward rules.
- [ ] Build the append-only ledger audit surface.
- [ ] Implement locked-post purchase.
- [ ] Create recipient key envelopes.
- [ ] Build unlock restoration across sessions/devices.
- [ ] Implement transaction history.
- [ ] Add anti-farming and idempotency checks.

## Phase 5 - Communities

- [ ] Build community discovery and creation.
- [ ] Implement public/private membership.
- [ ] Implement survey-gated applications.
- [ ] Implement owner/admin/moderator/member permissions.
- [ ] Implement moderator review and reports.
- [ ] Implement community keys and exclusive posts.

## Phase 6 - Privacy and Security

- [ ] Complete AES-GCM and X25519 flows.
- [ ] Complete passphrase recovery and key rotation.
- [ ] Prevent capture on protected Android screens.
- [ ] Add iOS app-switcher protection.
- [ ] Add background obscuring and resume checks.
- [ ] Reject links and obfuscated URL forms.
- [ ] Audit authorization and private data exposure.
- [ ] Run security and concurrency tests.

## Phase 7 - Production

- [ ] Optimize indexed queries and pagination.
- [ ] Add accessibility labels and dynamic text support.
- [ ] Complete error telemetry that excludes secrets and plaintext.
- [ ] Add focused automated tests.
- [ ] Configure production Convex deployment.
- [ ] Configure EAS build and update policies.
- [ ] Prepare store configuration and release checks.
