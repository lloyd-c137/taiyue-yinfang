# Progress

Last updated: 2026-11-26.

## Goal

Consolidate legacy Tech Console capabilities into latest `origin/main` without losing user work or performing an unapproved online migration/cutover.

## Git

- Branch: `integration/unified-platform`, based on fetched `origin/main` `042ea912da5eea53c000559263a12d3b9a04a5fe`.
- Latest integration commit: `2a82c62` (`test: rehearse guarded legacy schema replay`).
- Draft PR: [#15](https://github.com/lloyd-c137/taiyue-yinfang/pull/15), open against `main`.
- Worktree: `/private/tmp/taiyue-integration`.
- Original dirty worktree, `taiyue-v2` artifact worktree, and model-hub worktree preserved.

## Completed

- Fetched latest refs and confirmed branch divergence: main ahead 251, legacy ahead 1, merge base `a5732fe5351f2706e80a380a54395129348e8e9b`.
- Created isolated integration branch and initial audit documents.
- Confirmed old independent TECH_OWNER source and new unified TECH source paths.
- Read-only audit confirmed staging D1 migration-lineage and TECH role CHECK mismatch.
- Previous temporary Worker update was rolled back; current health is staging and no new unified TECH user was created.
- Added bounded project-settings printer identity fallback in main 3MF parser and regression coverage; API suite (74 tests) and API typecheck pass.
- Added `scripts/test-legacy-tech-upgrade.py` and `pnpm test:legacy-tech-upgrade`; it reconstructs pinned legacy migrations, reproduces the ordinary replay blockers, then applies an audited test-only DDL allowlist and locale restore. The resulting shared columns and main indexes match a fresh main schema; synthetic records and foreign keys pass.
- Full `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm i18n:check`, `pnpm test:v1-upgrade`, onboarding/credit migration tests, and Connector Node tests pass. Gateway Python tests remain NOT_TESTED because dependency installation stalled.
- Playwright visually loaded the main login screen, but `/api/v1/auth/me` returned 500 because the API was not running; authenticated browser role flows remain unverified.

## In progress

- Complete per-feature merge matrix and P2S capability map.
- Design a replay-safe compatibility bridge and account conversion after the fixture identifies all conflicts.
- Evaluate safe local slicing command transport; current static bootstrap header is insufficient for user authorization.

## Not done

- No bridge migration, account conversion, browser login, full suite, local slicer verification, or real-device test.
- No D1 write or Worker switch in this task. Draft PR is open; migration ledger/D1 execution, authenticated browser roles, account conversion, and local slicing remain incomplete.

## Next actions

1. Inventory all main migration conflicts against the actual legacy schema, including table rebuilds and existing data.
2. Implement and test an explicit compatibility bridge and account conversion policy without shared D1 writes.
3. Finish the capability matrix, including why local slicing is not yet exposed.
4. Run the full main test/typecheck/build/i18n and migration suite, then browser/scope checks.
5. Extend the runbook with the D1 ledger execution procedure and recovery rehearsal, then update Draft PR #15; stop before online data migration or production cutover.
