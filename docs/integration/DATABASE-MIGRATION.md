# Database Migration Plan

Status: BLOCKED for shared/online D1; isolated fixture proves the current main chain is not replay-safe on the legacy lineage.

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

## Current blocker

Main's migration chain begins with `0012_teacher_only_makerworld.sql`, while remote D1 records a different `0012_student_favorites.sql`; main reports `0012`–`0041` pending. Several legacy tables/columns already overlap main migration effects. No bridge SQL has been approved or tested yet.

## Isolated evidence

`pnpm test:legacy-tech-upgrade` reconstructs all twelve byte-for-byte pinned legacy migration fixtures (provenance and SHA-256 are in `scripts/fixtures/legacy-tech-migrations/README.md`) and seeds synthetic admin/student/TECH_OWNER/session/Gateway/printer/diagnostic rows. It verifies main `0012`–`0015` can run on this empty legacy fixture and preserve those representative rows, then confirms two hazards:

1. Main `0015_tech_role.sql` rebuilds `users` without `preferred_locale`, so a non-default preference is lost before `0016` recreates the column with `zh-CN` default.
2. Main `0016_i18n_p2s_onboarding.sql` fails on the legacy schema at duplicate `printers.gateway_id`.

The test deliberately does not claim a compatibility upgrade. A replay-safe bridge still needs explicit per-migration handling and representative preservation assertions before any shared database write.
