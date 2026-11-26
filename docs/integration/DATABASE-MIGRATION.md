# Database Migration Plan

Status: **BLOCKED** for legacy databases containing order rows; no production-safe bridge is ready. A guarded SQLite schema-comparison simulation passes with connection-level FK enforcement disabled, but this is not Cloudflare D1 evidence.

## Non-negotiable

- Never edit historical migrations already applied in any shared environment.
- Do not run `wrangler d1 migrations apply` against the live staging domain as a trial.
- Use main as target schema, not as a reason to replay every numbered file.
- Preserve every row and verify FKs, indexes, balances, tasks, model references, and R2 keys.
- Back up and rehearse recovery before any later approved online cutover.

## Required work

1. Recreate the accurate legacy schema from the old branch migration files in an isolated SQLite/D1 test database.
2. Compare with the read-only remote schema, including columns, CHECKs, indexes, FKs, and migration ledger.
3. Build an explicit legacy-to-main upgrade path that handles already-equivalent changes without rerunning conflicting SQL.
4. Test both clean main upgrades and the legacy TECH-console lineage; verify idempotency and interrupted-run behavior.
5. Validate data preservation using synthetic but structurally accurate rows, including users, wallets, point ledger, models, orders, gateways, printers, and logs.
6. Document backup/restore and worker/database compatibility in `DEPLOYMENT-RUNBOOK.md`.

## Current blockers

- Main's migration chain begins with `0012_teacher_only_makerworld.sql`, while the read-only staging ledger records a different `0012_student_favorites.sql`; main reports `0012`–`0041` pending.
- `0012_teacher_only_makerworld.sql` rebuilds `models` by dropping the old table. With foreign-key enforcement enabled and a legacy `print_tasks` row referencing a model, applying this migration fails at transaction commit with `FOREIGN KEY constraint failed`. A focused in-memory SQLite reproduction returns an empty final `PRAGMA foreign_key_check`, consistent with a deferred-FK violation counter caused by the parent-table drop/recreate sequence. This needs a D1-compatible migration design and a Cloudflare local D1 reproduction before any bridge can be considered.
- A populated local Wrangler D1 run attempting the same migration returned Wrangler's generic `internal error`; it did not provide enough detail to establish D1's exact underlying failure. Treat it as a failed D1 rehearsal, not a pass or a confirmed diagnosis.
- Main `0015` drops `preferred_locale`; main `0016` has duplicate DDL against the legacy schema. These are separate issues and remain.

## Isolated evidence

`pnpm test:legacy-tech-upgrade` reconstructs all twelve byte-for-byte pinned legacy migration fixtures (provenance and SHA-256 are in `scripts/fixtures/legacy-tech-migrations/README.md`) and seeds synthetic admin/student/TECH_OWNER/session/Gateway/printer/diagnostic rows. It confirms the ordinary legacy path has these hazards:

1. Main `0012_teacher_only_makerworld.sql` fails with FK enforcement enabled when a legacy order references a model being rebuilt.
2. Main `0015_tech_role.sql` rebuilds `users` without `preferred_locale`, so a non-default preference is lost before `0016` recreates the column with `zh-CN` default.
3. Main `0016_i18n_p2s_onboarding.sql` fails on the legacy schema at duplicate `printers.gateway_id`.

The script separately runs an explicit test-only allowlist for known equivalent duplicate columns/tables/indexes, preserves locale values around the main users rebuild, applies main `0016`–`0041`, and compares every shared table's columns, CHECKs, foreign keys, unique constraints, and main indexes to a clean database upgraded through the full main chain. This comparison simulation intentionally uses SQLite connection-level FK enforcement off and then checks final FK consistency; it passes schema/data comparison, but it is not an executable migration recipe and cannot override the FK-enforced failure above.

This is not a production bridge: it does not establish a D1-compatible resolution of the populated `0012` FK failure, reconcile Cloudflare's `d1_migrations` ledger, or test interruption/resume. Before cutover, design a forward-only bridge that preserves the full child-table graph (including `print_tasks` and any further references), locale values, and all business rows; run it through Cloudflare's isolated D1 simulator against structurally accurate populated fixtures; verify exact ledger behavior and recovery from interruption; only then prepare an approved production runbook. No online write is authorized here.
