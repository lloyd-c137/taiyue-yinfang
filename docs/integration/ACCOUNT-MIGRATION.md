# Account Migration

Status: policy defined; account conversion is still not implemented, and no unified TECH account was written.

## Source and target

- Source: legacy `tech_owners` + `tech_sessions`.
- Target: main `users` row with `role='TECH'`, correct `store_id`, unified `sessions`.
- Target uniqueness is `(store_id, login)`; main account wins on collisions.

## Rules

Require explicit owner/store authorization; do not grant TECH to every legacy owner. Do not copy old sessions. Preserve audit linkage via a non-secret mapping record or audit detail. Check status and collision first. Never overwrite an existing unified account. Keep legacy tables until separately approved cleanup.

## Credential evidence

The pinned legacy TECH branch and main both store `password_hash`, `password_salt`, and `password_iter` using PBKDF2-SHA256 with a 256-bit output and Base64 hash/salt. The derivation functions match; main removed the old TOTP helpers but retained the same password derivation. `apps/api/test/legacy-tech-password-compat.test.ts` verifies a synthetic legacy-format row through the current unified verifier. `pnpm test:legacy-tech-password-worker` additionally runs the exact current `crypto.ts` verifier inside Wrangler's local `workerd` with a synthetic 210,000-iteration legacy hash; the correct password passes and a wrong password fails. This supports carrying verified hash fields without plaintext, then setting `must_change_password=1` so first unified login requires a new password. This is local runtime evidence only; the deployed production Worker has not been tested with such an account.

Do not carry legacy sessions, failed-login counters, lock timers, or authenticator state into the unified account. Map `ACTIVE` / `DISABLED` deliberately, reset lockout state, and leave the old account/session rows intact for audit. A conflicting `(store_id, login)` is a stop condition; main wins and receives no changes.

Legacy TECH_OWNER has no store ownership in its old row shape. Mapping every row to a main `TECH` record would grant store-scoped ADMIN capabilities without an authorization basis. Require a signed-off owner-to-store mapping and permission confirmation; even though the hash format is compatible, require a password change on first unified login.

## Current state

The prior failed attempt to insert `techowner` into remote `users` was rejected by the old role CHECK; no new unified TECH account was created. The old TECH_OWNER row remains separate. No more online account writes are authorized by this task.

The isolated D1 replay leaves legacy `tech_owners` and `tech_sessions` unchanged and confirms no unified TECH user is created. The password-format unit test passes, but no account conversion is tested because there is no authorized owner-to-store mapping fixture or approved conversion interface yet.
