# TripSplit Security Specification (Phase 0 TDD)

## Data Invariants
1. All Firestore reads and writes require verified authentication (`request.auth != null && request.auth.token.email_verified == true`).
2. User profiles (`/users/{userId}`) are strictly owner-only; no user can read or mutate another user's profile or email.
3. Trip membership is governed by the Master Gate (`/trips/{tripId}/members/{request.auth.uid}` or `memberUids` bounded <= 30).
4. A non-member cannot read, list, or mutate any trip, member, stop, expense, or activity log.
5. Joining a trip via `/joinCodes/{code}` never grants `admin` role—a self-joining user may only create their own member document with `role == 'member'` and `uid == request.auth.uid`.
6. Once a trip's status is `'closed'`, stops, expenses, settlements, and self-leave actions are locked against mutations until an Admin reopens the trip.
7. Trip activity logs (`/trips/{tripId}/logs/{logId}`) are append-only by verified trip members (`actorUid == request.auth.uid`, `createdAt == request.time`) and immutable (`update, delete: if false`).
8. All document IDs (`tripId`, `memberId`, `stopId`, `expenseId`, `settlementId`, `logId`, `code`) are validated against `^[a-zA-Z0-9_\-]+$` (<= 128 chars).
9. Members may only edit their own contact details (`phone`, `emergencyContact`, `paymentHandle`, `displayName`, and verified `request.auth.token.email`) or set their own status from `'active'` to `'left'`; they cannot promote roles or set `'removed'`.
10. En-route settlements (`/trips/{tripId}/settlements/{settlementId}`) require positive integer `amountMinor`, `fromMemberId != toMemberId`, active trip status, and `createdByUid == request.auth.uid`.

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/trips/trip-1` or `/trips/trip-1/logs`.
2. Authenticated user reading `/users/other-uid`.
3. Non-member listing `/trips` without `memberUids` membership filter.
4. Non-member creating `/trips/trip-1/expenses/exp-1` or `/trips/trip-1/logs/log-1`.
5. Member injecting a shadow field (`isAdminOverride: true`) into `/trips/trip-1/expenses/exp-1`.
6. Self-joining user setting `role: 'admin'` on `/trips/trip-1/members/{uid}`.
7. User creating a trip with `createdBy != request.auth.uid` or log with `actorUid != request.auth.uid` (identity spoofing).
8. User setting `createdAt` to a client-backdated timestamp instead of `request.time`.
9. User attempting to update or delete an existing `/trips/trip-1/logs/log-1` audit entry.
10. Member attempting to edit an expense after `/trips/trip-1` status is `'closed'`.
11. User listing `/joinCodes` collection to scrape active trip invite codes.
12. Unverified email (`email_verified: false`) attempting any write.
