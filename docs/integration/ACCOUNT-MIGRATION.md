# Account Migration

Status: design only; no unified TECH account was written.

## Source and target

- Source: legacy `tech_owners` + `tech_sessions`.
- Target: main `users` row with `role='TECH'`, correct `store_id`, unified `sessions`.
- Target uniqueness is `(store_id, login)`; main account wins on collisions.

## Rules

Require explicit owner/store authorization; do not grant TECH to every legacy owner. Do not copy old sessions. Preserve audit linkage via a non-secret mapping record or audit detail. Check status and collision first. If hash compatibility is not proven, issue a one-time reset through the unified account service; never store or export plaintext credentials. Keep legacy tables until separately approved cleanup.

Legacy TECH_OWNER has no store ownership in its old row shape. Mapping every row to a main `TECH` record would grant store-scoped ADMIN capabilities without an authorization basis. Require explicit owner, store, and permission confirmation; require password reset if the hash cannot be verified against the current login service.

## Current state

The prior failed attempt to insert `techowner` into remote `users` was rejected by the old role CHECK; no new unified TECH account was created. The old TECH_OWNER row remains separate. No more online account writes are authorized by this task.

The isolated test leaves legacy `tech_owners` and `tech_sessions` unchanged and confirms no unified TECH user is created. It does not test account conversion because there is no authorized owner-to-store mapping fixture or approved conversion interface yet.
