# Database Migration Plan

Status: **PARTIAL**. A test-only, guarded replay now passes through Wrangler local D1 against the pinned legacy schema and populated synthetic rows. No production-ready bridge/ledger procedure or interruption recovery is implemented.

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

- Main's migration chain begins with `0012_teacher_only_makerworld.sql`, while the read-only staging ledger records a different `0012_student_favorites.sql`; the staging audit predates integration migrations `0042_legacy_tech_account_mappings.sql`, `0043_tech_local_slicing_jobs.sql`, and `0044_printer_file_operation_active_unique.sql`. Main `0012`–`0044` remains pending on the observed staging ledger.
- The unmodified `0012_teacher_only_makerworld.sql` rebuilds `models` by dropping the old table and fails under FK enforcement when legacy `print_tasks` or `student_favorites` references the model. A focused in-memory SQLite test reproduces the deferred FK failure.
- A test-only forward replay detaches the dependent legacy tables (`issues`, `task_events`, `print_tasks`, `student_favorites`) into unconstrained backup tables, runs main `0012`, then recreates the original schemas, indexes, and rows in dependency order. The full main 0012–0044 chain also uses the audited duplicate-DDL allowlist, snapshots locale/favorites across the `users` rebuild, adds the legacy account mapping and local slicing schemas, and creates the active printer-file-operation unique index. This passes through Wrangler local D1 with populated representative rows and zero `pragma_foreign_key_check` errors.
- The earlier unmodified populated Wrangler D1 attempt returned a generic internal error. The guarded local test now succeeds, but the older raw error does not establish its internal cause.
- Main `0015` drops `preferred_locale`; main `0016` has duplicate DDL against the legacy schema. The test-only snapshots and allowlist address these fixture conflicts, but this has not been packaged as a target-specific, reviewable migration/ledger procedure.

## Isolated evidence

`pnpm test:legacy-tech-upgrade` reconstructs all twelve byte-for-byte pinned legacy migration fixtures (provenance and SHA-256 are in `scripts/fixtures/legacy-tech-migrations/README.md`) and seeds synthetic admin/student/TECH_OWNER/session/Gateway/printer/diagnostic/order rows. It confirms the ordinary legacy path has these hazards:

1. Main `0012_teacher_only_makerworld.sql` fails with FK enforcement enabled when a legacy order references a model being rebuilt.
2. Main `0015_tech_role.sql` rebuilds `users` without `preferred_locale`, so a non-default preference is lost before `0016` recreates the column with `zh-CN` default.
3. Main `0016_i18n_p2s_onboarding.sql` fails on the legacy schema at duplicate `printers.gateway_id`.

The first half separately runs an explicit test-only allowlist for known equivalent duplicate columns/tables/indexes, preserves locale values around the main users rebuild, applies main `0016`–`0044`, and compares every shared table's columns, CHECKs, foreign keys, unique constraints, and main indexes to a clean database upgraded through the full main chain. This comparison simulation intentionally uses SQLite connection-level FK enforcement off and is schema-comparison evidence only.

`scripts/prepare-legacy-tech-bridge.py` now generates a review-only migration bundle after exact application-schema and ledger validation. It compares every application `sqlite_master` SQL definition to the pinned legacy fixtures, requires exactly the twelve expected legacy migration names, refuses any changed schema/ledger, records content hashes, and does not connect to or write a database. Staging's read-only schema export matched the fixture with fingerprint `5697f64243a141fa77e19fa25decf2d9e5ce57026df2492e82b6d2dfc2b4eeb1`.

The second half, `scripts/test-legacy-tech-d1-bridge.py`, uses a temporary Wrangler local D1. It applies the twelve pinned legacy migrations, inserts synthetic users, wallet/ledger, model/order/event/issue/favorite, legacy TECH auth, Gateway/printer, command, and diagnostic rows, exports only its local schema/ledger, runs the generator, and applies the generated FK-safe wrapper plus guarded full main chain through 0044. It asserts the unified TECH role CHECK, preserved locale and representative business rows, legacy TECH auth isolation, no temporary tables, `model_slice_jobs`, both Gateway slicing columns, the active printer-file-operation index, all 47 current main migration ledger entries, and zero foreign-key violations. It also proves changed schema/ledger snapshots are rejected without bundle output, and a failed migration transaction leaves neither partial DDL nor a ledger row before a corrected retry succeeds exactly once (48 ledger entries including the retry probe). Migration 0044 fails closed if the target has duplicate unresolved file operations for a printer; this requires a read-only duplicate preflight and explicit reconciliation before application. `pnpm test:legacy-tech-upgrade` runs both halves.

The generated bundle is still not approved for production: the staging export was schema-only, no exact database backup was restored into a protected rehearsal, and failure/retry has only been tested on temporary local D1. Before cutover, review every generated migration/skip and manifest, rehearse backup restore and restart against the exact target snapshot, and map all resulting D1 ledger names. No online write is authorized here.
