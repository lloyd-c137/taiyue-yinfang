# Deployment Runbook

Status: NOT READY. This document is not authorization to deploy or migrate data.

## Current route (verified 2026-11-27)

`https://taiyue.lloydev.site` is bound to Worker `taiyue-api-staging` and D1 `taiyue-staging`; read-only health returned `env=staging`. Cloudflare deployment history reports the active version as the prior legacy deployment `f78cdce8-d133-4f8c-9428-e948b962baa5`. The production D1 ID in main is a placeholder. Do not treat staging as production or use this runbook as change authorization.

## Isolated staging snapshot rehearsal (PASS; no cutover)

On 2026-11-27, Wrangler read-only schema and ledger snapshots matched the pinned legacy schema exactly: 61 application SQL objects, the 12-entry legacy ledger, fingerprint `5697f64243a141fa77e19fa25decf2d9e5ce57026df2492e82b6d2dfc2b4eeb1`. A 188,667-byte D1 export (SHA-256 `d7012e283f9ddfb97f34880890547f69dc16836a8236900c239f7ded49420650`) was temporarily stored with restrictive local permissions and restored to isolated Wrangler local D1.

`pnpm test:legacy-tech-backup-rehearsal -- --backup-sql <protected-export.sql> --schema-json <read-only-schema.json> --ledger-json <read-only-ledger.json>` now reproduces the offline rehearsal. It validates the baseline, generates a guarded bundle, restores the backup, applies main `0012`–`0044`, checks account/session/legacy-row and FK preservation, then tests a deliberately failing migration and corrected retry. A local Worker started against the migrated copy; a synthetic TECH unified login and TECH orders request succeeded. Temporary backup and D1 copies were deleted after the test. Wrangler was forced to `--local` for all restore/apply/runtime checks. No remote D1 write, real account conversion, or Worker cutover occurred.

The staging snapshot had 1 ADMIN, 1 TEACHER, 4 active ADMIN sessions, 1 active TEACHER session, 1 legacy TECH_OWNER and 2 legacy TECH sessions. It had no class memberships, points, orders or models. Main migration `0012` seeded 491 catalogue entries into the local migrated copy. This is expected target-main data, not preserved legacy data.

The pinned legacy Worker source at `409a1b5c7eb3c09ebd5a0f983e29b8d11b036c7d` was also compiled and run against an isolated D1 upgraded through main `0044`. A synthetic legacy TECH_OWNER authenticated successfully, proving the old auth tables and verifier remain usable. With a second synthetic store present, legacy `/api/v1/tech/devices` returned printers from both stores while `/api/v1/tech/gateways` returned only the configured `main` store. This proves the pinned old Worker is not a safe rollback target after multi-store data is written. The test did not establish that this commit exactly matches the active Cloudflare Worker.

## Preconditions for any future remote migration

- Obtain a fresh target-specific schema and migration-ledger snapshot; do not assume the staging fingerprint applies to production.
- Take and verify a protected, restorable D1 backup and required R2/object-reference inventory. Record active Worker and binding versions.
- Generate a one-time bridge from that exact snapshot; review every migration file, compatibility skip and manifest hash.
- Restore the exact backup into isolated D1 and rehearse the bridge, retry/restart behavior, foreign-key checks and old/new Worker compatibility.
- Reconcile duplicate unresolved printer file operations, model references, session transitions, indexes, balances, order states and R2 keys before apply.
- Confirm `users.role` constraint, role/object/store scope, exact D1 binding, secrets, R2 bucket and Durable Object compatibility.
- Obtain approved store/owner mappings for each legacy TECH account. Convert only approved accounts, preserve collisions in favor of main, require password reset, and copy no legacy sessions.
- Coordinate maintenance window, pause writes and document the exact point at which writes resume. Keep old and new Worker compatibility explicit across the D1 transition.
- Validate the Node Connector version and Gateway protocol compatibility before routing device operations. Do not start real printer actions as part of a software health check.
- Deploy the new Worker only after the database state is verified; confirm `/api/v1/health`, unified ADMIN/TEACHER/TECH login, same-store scope, TECH-only route guards, and non-device business smoke flows.
- Keep Worker rollback and D1 recovery as separate procedures. A Worker rollback does not revert D1. Do not roll back to the pinned legacy TECH Worker after multi-store data is present because its printer list is not store-scoped. If new-schema writes have occurred, stop traffic and use the rehearsed restore/forward-repair decision; do not blindly replay or roll back migration files.
- Resume normal writes only after the owner verifies the database/Worker pair and records the outcome.

## Read-only bridge preflight

The review-only bundle generator requires two Wrangler JSON exports made with `SELECT` statements only: `sqlite_master` (`type,name,tbl_name,sql`) and `d1_migrations` (`name`). For example, save the output of `wrangler d1 execute taiyue-staging --remote --command "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE type IN ('table','index','trigger') ORDER BY type,name" --json` and the corresponding migration-ledger query. Then run `python3 scripts/prepare-legacy-tech-bridge.py --schema-json <schema.json> --ledger-json <ledger.json> --output-dir <new-review-directory>`. It refuses schema/ledger drift and never executes the generated files. A passing preflight does not authorize a migration; first restore the exact D1 backup into an isolated environment and rehearse the bundle and recovery path.

## Production

No production D1 migration, account change, or Worker cutover is authorized by this task. Production exact-target backup restore, migration-ledger reconciliation, process-loss recovery, explicit account mapping, and production old/new Worker compatibility remain NOT_TESTED. Require explicit later approval after those target-specific checks are reviewed; this runbook does not itself authorize execution.
