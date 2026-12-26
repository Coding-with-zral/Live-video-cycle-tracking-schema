# CycleTrack Security Specification

## 1. Data Invariants

1. Every document under `/users/{userId}/...` belongs exclusively to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. `ownerId` is mandatory on every document, must match `request.auth.uid` on create, and is immutable on update.
3. `createdAt` is validated against `request.time` on create and is immutable on update; `updatedAt` is validated against `request.time` on update.
4. No shadow/unknown fields are allowed on create or update (`keys().hasOnly(...)` and `diff().affectedKeys().hasOnly(...)`).
5. Every document ID path variable matches `^[a-zA-Z0-9_\-]+$` and is at most 128 characters.
6. Every string, array, and map field enforces explicit type and size bounds.
7. Schedules must reference an existing video belonging to the same user on create.
8. Webhook URLs must start with `http://` or `https://` and stay under 500 characters; outbound server dispatch blocks loopback, private, and link-local hosts.
9. Cycles and webhook logs are append-and-delete audit records (immutable after creation).

## 2. Dirty Dozen Test Payloads (Expected: PERMISSION_DENIED)

1. Unauthenticated read of `/users/alice/videos`.
2. Verified user `bob` reading `/users/alice/cycles/c1`.
3. Unverified email user creating `/users/alice/videos/v1`.
4. Spoofed `ownerId: "alice"` when authenticated as `bob`.
5. Shadow field `{ isAdmin: true }` injected into a video create payload.
6. Invalid video document ID containing spaces or > 128 chars.
7. Video create with a 300-char title or non-sha256 fingerprint.
8. Mutating `ownerId` or `createdAt` on an existing video update.
9. Creating a schedule referencing a nonexistent `videoId`.
10. Webhook create with `javascript:alert(1)` URL scheme.
11. Unbounded `tags` array with 50 entries on a video document.
12. Updating an existing cycle or webhookLog audit record.
