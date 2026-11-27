# Baseline Audit

Audit date: 2026-11-27. Latest fetch completed before comparison.

## Git baseline

- `origin/main`: `042ea912da5eea53c000559263a12d3b9a04a5fe`, PR #14 merge; contains PR #11, #13, #14.
- Legacy `origin/feat/tech-console-ui`: `409a1b5c7eb3c09ebd5a0f983e29b8d11b036c7d`.
- Merge base: `a5732fe5351f2706e80a380a54395129348e8e9b`.
- `git rev-list --left-right --count origin/main...origin/feat/tech-console-ui`: `251 1` (main-only, legacy-only).
- The single legacy-only commit changes 35 paths (631 insertions, 310 deletions); see `MERGE-MATRIX.md`.
- Integration branch `integration/unified-platform` was created in `/private/tmp/taiyue-integration` from `origin/main`.

## Worktree preservation

- `/Users/mac/Developing/taiyue-yinfang`: dirty legacy branch. Preserve modified `crypto.ts`, `routes/tech.ts`, `wrangler.jsonc`, auth locale files, `Auth.tsx`, `bootstrap-owner.mjs`, and untracked `result.json`. No changes were made there during this integration task.
- `/private/tmp/taiyue-tech-admin`: clean `codex/tech-admin-operations` at `8d8f766`.
- `/private/tmp/taiyue-v2`: `feat/taiyue-v2-platform` at `a102263`, with pre-existing untracked Playwright artifacts; preserve.
- `/private/tmp/taiyue-model-hub`: clean research worktree at `df45d63`.
- Local `main` is stale at `a350f33`; use fetched `origin/main`, not local `main`.

## Runtime and database evidence

- `https://taiyue.lloydev.site/api/v1/health` returned `{"ok":true,"env":"staging"}`.
- The domain targets `taiyue-api-staging` and `taiyue-staging` D1, not the placeholder production database.
- The active Worker was rolled back to version `f78cdce8-d133-4f8c-9428-e948b962baa5` after a brief incompatible main deployment. Worker rollback does not change D1.
- Remote `d1_migrations` contains the legacy chain `0001_init.sql` through `0012_student_favorites.sql`; the current main chain reports `0012_teacher_only_makerworld.sql` through `0041_classroom_experiments.sql` pending.
- Remote `users.role` CHECK currently allows only `STUDENT`, `TEACHER`, `ADMIN`; old `tech_owners` and `tech_sessions` also exist. A TECH insert was rejected by this CHECK and no unified TECH user row was created.
- Repeated the read-only audit on 2026-11-27 using Wrangler against the explicitly selected `lloyd` account: D1 still reports exactly the twelve legacy migration names, and `users.role` still excludes `TECH`. Wrangler metadata reported `changed_db=false` and `rows_written=0`. Staging `printers.gateway_id`, `gateways.connector_id`, `preferred_locale`, and `student_favorites` are present.
- Initial audit exported only staging `sqlite_master` definitions and migration names, then compared them against all twelve pinned legacy migrations. All 61 application table/index/trigger SQL definitions matched exactly; the three additional SQL objects were D1 system objects (`_cf_KV`, `d1_migrations`, `sqlite_sequence`). The schema fingerprint is `5697f64243a141fa77e19fa25decf2d9e5ce57026df2492e82b6d2dfc2b4eeb1`. At that initial capture, no row data was exported; the review-only bundle generated from those exports was outside Git.
- Later on 2026-11-27, after explicitly selecting the same Cloudflare account, a read-only Wrangler D1 export created a temporary protected backup for the migration rehearsal. The 188,667-byte SQL export (SHA-256 `d7012e283f9ddfb97f34880890547f69dc16836a8236900c239f7ded49420650`) was restored only to isolated local Wrangler D1. Aggregate-only baseline was 1 ADMIN, 1 TEACHER, 4 active ADMIN sessions, 1 active TEACHER session, 1 `tech_owners` row, 2 `tech_sessions` rows, and zero class memberships, point-ledger rows, orders, or models. The backup and restored D1 were removed after rehearsal; no account values or row data were added to Git.
- The same exact schema fingerprint and twelve-entry ledger generated a temporary bridge bundle. Applying it locally through main `0044` preserved the observed role/session/legacy rows, produced zero FK errors, added TECH to the role constraint, and seeded 491 models from main migration `0012`. A synthetic local TECH account then logged in through the unified Worker running against the restored/migrated copy. This is isolated migration/runtime evidence, not a remote migration or Worker cutover.
- The attempted main Worker deployment was rolled back; no main migrations were applied. Treat the previous legacy `tech_owners` account write as historical, not as unified-account migration.
- Since this read-only snapshot, the integration branch added migration `0042_legacy_tech_account_mappings.sql` and a local-only synthetic-tested account converter. Neither has been applied to staging or production; the observed remote schema and ledger remain the baseline above.

## Validation already observed

- Main source typecheck and web build passed in an isolated temporary worktree with a temporary PBKDF2 iteration cap adjustment. This is not a full compatibility or runtime pass.
- Read-only D1 schema and migration-ledger inspection passed.
- At this read-only baseline capture, full migration, account-conversion, browser, and device tests remained NOT_TESTED. Subsequent isolated account-tool and local D1 tests are recorded in `TEST-REPORT.md`; real account conversion and production migration remain NOT_TESTED.
