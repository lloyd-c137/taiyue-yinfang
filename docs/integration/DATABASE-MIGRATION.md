# Database Migration Plan

Status: **PARTIAL**. The exact 2026-11-27 staging D1 export was restored into an isolated local Wrangler D1 and the generated bridge applied through main `0044`. Forced SQL failure and a separate whole Wrangler/workerd process-group kill during a long local migration both left no partial migration DDL or ledger row; corrected retries committed once. Production crash recovery remains unverified and online use is not authorized.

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
- The earlier unmodified populated Wrangler D1 attempt returned a generic internal error. The guarded local replay and the exact staging snapshot replay now succeed, but the older raw error does not establish its internal cause.
- Main `0015` drops `preferred_locale`; main `0016` has duplicate DDL against the legacy schema. The generated bundle snapshots locale/favorites and applies the audited duplicate-DDL allowlist. The bundle is still review-only; production ledger reconciliation, write procedure, production process-loss recovery and worker rollback compatibility remain open.

## Isolated evidence

`pnpm test:legacy-tech-upgrade` reconstructs all twelve byte-for-byte pinned legacy migration fixtures (provenance and SHA-256 are in `scripts/fixtures/legacy-tech-migrations/README.md`) and seeds synthetic admin/student/TECH_OWNER/session/Gateway/printer/diagnostic/order rows. It confirms the ordinary legacy path has these hazards:

1. Main `0012_teacher_only_makerworld.sql` fails with FK enforcement enabled when a legacy order references a model being rebuilt.
2. Main `0015_tech_role.sql` rebuilds `users` without `preferred_locale`, so a non-default preference is lost before `0016` recreates the column with `zh-CN` default.
3. Main `0016_i18n_p2s_onboarding.sql` fails on the legacy schema at duplicate `printers.gateway_id`.

The first half separately runs an explicit test-only allowlist for known equivalent duplicate columns/tables/indexes, preserves locale values around the main users rebuild, applies main `0016`–`0044`, and compares every shared table's columns, CHECKs, foreign keys, unique constraints, and main indexes to a clean database upgraded through the full main chain. This comparison simulation intentionally uses SQLite connection-level FK enforcement off and is schema-comparison evidence only.

`scripts/prepare-legacy-tech-bridge.py` now generates a review-only migration bundle after exact application-schema and ledger validation. It compares every application `sqlite_master` SQL definition to the pinned legacy fixtures, requires exactly the twelve expected legacy migration names, refuses any changed schema/ledger, records content hashes, and does not connect to or write a database. Staging's read-only schema export matched the fixture with fingerprint `5697f64243a141fa77e19fa25decf2d9e5ce57026df2492e82b6d2dfc2b4eeb1`.

The second half, `scripts/test-legacy-tech-d1-bridge.py`, uses a temporary Wrangler local D1. It applies the twelve pinned legacy migrations, inserts synthetic users, wallet/ledger, model/order/event/issue/favorite, legacy TECH auth, Gateway/printer, command, and diagnostic rows, exports only its local schema/ledger, runs the generator, and applies the generated FK-safe wrapper plus guarded full main chain through 0044. It asserts the unified TECH role CHECK, preserved locale and representative business rows, legacy TECH auth isolation, no temporary tables, `model_slice_jobs`, both Gateway slicing columns, the active printer-file-operation index, all 47 current main migration ledger entries, and zero foreign-key violations. It also proves changed schema/ledger snapshots are rejected without bundle output, a failed migration transaction leaves neither partial DDL nor a ledger row before a corrected retry succeeds exactly once (48 ledger entries including that retry), and killing the entire Wrangler/workerd process group during a synthetic 12-million-row migration leaves no partial table, rows, or ledger record before a corrected retry succeeds exactly once (49 ledger entries). The process-loss test uses only the disposable pinned-fixture database; it is local runtime evidence, not production D1 recovery evidence. Migration 0044 fails closed if the target has duplicate unresolved file operations for a printer; this requires a read-only duplicate preflight and explicit reconciliation before application. `pnpm test:legacy-tech-upgrade` runs both halves.

The additional exact-snapshot rehearsal is reproducible with `pnpm test:legacy-tech-backup-rehearsal -- --backup-sql <protected-d1-export.sql> --schema-json <read-only-schema.json> --ledger-json <read-only-ledger.json>`. The command runs the fingerprinted generator, copies the supplied backup into a mode-0700 temporary directory with the SQL file mode 0600, restores it to Wrangler local D1, applies the generated `0012`–`0044` bridge and performs the failure/retry probe. It asserts the snapshot-specific baseline and post-migration counts without printing account data, and deletes the temporary copy on exit. It never selects `--remote`.

For the 2026-11-27 staging snapshot, schema SHA-256 was `5697f64243a141fa77e19fa25decf2d9e5ce57026df2492e82b6d2dfc2b4eeb1`; the protected export was 188,667 bytes with SHA-256 `d7012e283f9ddfb97f34880890547f69dc16836a8236900c239f7ded49420650`. Before migration it held 1 ADMIN, 1 TEACHER, 4 active ADMIN sessions, 1 active TEACHER session, 1 legacy TECH_OWNER, 2 legacy TECH sessions, and zero models/class memberships/points/orders. After migration, all those account/session/legacy rows were preserved, foreign-key check remained empty, the main role CHECK included TECH, and main migration `0012` seeded 491 catalog entries. A new synthetic unified TECH account logged into the Worker running against this restored local D1 and `/api/v1/tech/orders` returned 200. The export and local copy were temporary and were removed after the repeatable rehearsal passed.

The generated bundle is still not approved for production. The exact staging snapshot has been restored and migrated only in local Wrangler D1; no remote migration, real account conversion, or Worker cutover occurred. Before any cutover, review every generated migration/skip and manifest, compare a fresh target backup and ledger, validate target-specific recovery and old/new Worker compatibility, and map all resulting D1 ledger names. No online write is authorized here.
