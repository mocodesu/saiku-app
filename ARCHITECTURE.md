# Vault Phase 0 Architecture

## Repository findings

- This is an existing Expo Router / React Native project using the Expo CNG workflow.
- Installed core versions are Expo 58.1.5, Expo Router 58.1.2, React Native 0.88.2, React 19.3.0, Convex 1.52.0, and TypeScript 6.0.3.
- A substantial Convex backend scaffold already exists: users, sessions, communities, posts, unlocks, votes, comments, reports, ledger records, rate limits, security events, and scheduled maintenance.
- Client crypto utilities exist for Argon2id, AES-GCM, X25519, SecureStore, and key wrapping.
- The repository is not at a runnable baseline:
  - The Convex provider references Clerk APIs and imports `useAuth` but does not import Clerk or its authentication provider.
  - `expo-crypto` is being used with the removed `randomBytes` API.
  - Noble import paths and TS Node types need correction.
  - React Native Unistyles is not currently installed or configured.
  - The app has no bound iOS/Android device or finished EAS build.

## Package compatibility

The repository's installed Expo SDK 58.1.5 is compatible with its React Native 0.88.2 pairing. Expo packages should remain on their SDK-compatible versions. The latest stable packages identified during research are:

| Package | Identified version | Intended role |
| --- | --- | --- |
| Expo | 58.1.5 | Mobile framework |
| Expo Router | 58.1.2 | Navigation |
| React Native | 0.88.2 | Expo SDK 58 pairing |
| React Native Unistyles | 3.9.2 | Styling |
| Convex | 1.52.0 | Backend and realtime database |
| @noble/ciphers | 2.5.0 | AES-GCM |
| @noble/curves | 2.5.2 | X25519 |
| @noble/hashes | 2.5.1 | Argon2id and SHA/HKDF |
| expo-secure-store | 58.0.4 | Native secret storage |
| expo-screen-capture | 58.0.6 | Android capture prevention and iOS app-switcher protection |

React Native 0.89.1 is newer than the Expo SDK pin and should not replace 0.88.2 until Expo publishes a compatible SDK upgrade.

## Authentication architecture

Use the existing custom Convex email/password implementation rather than adding Clerk. The backend must remain authoritative for:

- Password Argon2id hashes.
- Email verification.
- Three-failure progressive lockouts.
- Refresh session hashes.
- Short-lived RS256 access tokens.
- Session creation, revocation, expiration, and refresh.
- Authentication events and rate limits.

The mobile app will use an Expo Router auth session backed by SecureStore on native and a non-persistent web fallback. Access tokens are never stored in plaintext application state; refresh material is stored as a native secret. Public queries never expose email or password data.

The existing broken Clerk/Convex provider is to be replaced only in the authentication foundation phase after this architecture is approved.

## Encryption and visibility model

Vault will distinguish intentionally public data from private data and will not falsely claim full-platform E2E encryption.

### Public metadata

The server may store and index:

- Anonymous handle and avatar seed.
- Community names and public descriptions.
- Post kind, timestamps, vote totals, unlock price, and moderation status.
- Anonymous author ID.
- Points balances and ledger records.

The server must not expose private account email, auth identifiers, password material, plaintext moderation evidence, or decrypted protected content.

### Public posts

Public post title and body are user-encrypted when genuinely private publication is required. A public decryption seed may make content readable by all users, but this is deliberately **not E2E encryption**. It is only an obfuscation and key-distribution mechanism.

No server-side plaintext search or moderation inspection will be performed. If search or server moderation is required later, encrypted payloads must remain separate from unencrypted opt-in metadata.

### Community posts

Community content will use a community content key. The server stores wrapped community keys and membership grants, never the plaintext key.

### Locked posts

Locked post payloads use a unique per-post content key. AES-GCM encrypts title/preview and protected body as applicable. The author receives a wrapped content key. A custodian envelope wraps the content key for the unlock service. Successful unlock creates an immutable unlock record and grants a recipient envelope for the buyer.

Purchases and key release happen atomically in one backend mutation. The client decrypts locally. Key restoration across devices relies on the user's account passphrase-wrapped master key and private-key recovery envelope.

### Moderation disclosure

Reports store encrypted details by default. An authorized reporter/moderator flow requires explicit disclosure; the server must only receive plaintext for a report if the user submits it for that purpose.

## Ledger model

Use append-only transaction and entry records. A transaction may contain multiple entries, but every entry must balance to zero. The frontend can never set an authoritative balance.

Required invariants:

- Every balance-changing operation uses a Convex mutation and an idempotency key.
- A balance and ledger update commit in one Convex transaction.
- Unlock checks post existence, access, price, and user balance atomically.
- Concurrent unlock attempts must be rejected or return the existing unlock rather than spend twice.
- Reward operations use deduplication and configurable daily caps.
- Reconciliation detects sum-of-entries not equal to zero and unexplained balance drift.

## Suggested folder structure

Keep route files in `src/app/` and put reusable implementation outside routes:

- `src/app/` - Expo Router screens and layouts.
- `src/components/ui/` - shared Vault controls and primitives.
- `src/components/feed/` - feed-specific presentation.
- `src/features/auth/` - auth context and screens.
- `src/features/feed/` - feed queries and mutations.
- `src/features/posts/` - post models and interactions.
- `src/features/communities/` - community models and membership.
- `src/features/points/` - balance and transaction presentation.
- `src/lib/crypto/` - reviewed cryptographic primitives.
- `src/lib/storage/` - SecureStore and web-safe session storage.
- `src/providers/` - Convex, auth, and app providers.
- `src/theme/` - Unistyles tokens and breakpoints.
- `convex/lib/` - authorization, errors, validation, ledger, and rate limits.
- `convex/` - public/internal queries, mutations, actions, jobs, and schema.

## Major architectural trade-offs

1. Convex cannot search ciphertext for meaningful content. Server-side title/search requires opt-in plaintext metadata or external encrypted-search infrastructure.
2. Community moderation can only inspect ciphertext unless members explicitly disclose reported content.
3. SecureStore is not a recovery guarantee; account recovery needs a separate user-controlled passphrase or recovery mechanism.
4. Mobile OS APIs cannot prevent external cameras or all third-party capture.
5. Captures and app-switcher overlays are protective UX, not cryptographic security boundaries.
6. Public posts cannot be genuine E2E from the server's perspective unless publication requires a shared public key and no private content is accessible to unauthorized recipients.

