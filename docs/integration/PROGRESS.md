# Progress

Last updated: 2026-11-26.

## Goal

Consolidate legacy Tech Console capabilities into latest `origin/main` without losing user work or performing an unapproved online migration/cutover.

## Git

- Branch: `integration/unified-platform`, based on fetched `origin/main` `042ea912da5eea53c000559263a12d3b9a04a5fe`.
- Integration branch commits and local worktree changes are recorded in the branch history and this progress log; latest migration audit changes are currently being committed.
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
- Added `scripts/test-legacy-tech-upgrade.py` and `pnpm test:legacy-tech-upgrade`; it reconstructs pinned legacy migrations and demonstrates that main `0012` fails with FK enforcement enabled when a synthetic legacy order references a rebuilt model. A separate FK-disabled schema-comparison simulation applies the audited DDL allowlist and locale restore and matches shared columns and indexes to a fresh main schema; this simulation is not D1 migration proof.
- A populated local Wrangler D1 replay of main `0012` failed with a generic internal error. The failure is recorded as FAIL/INCONCLUSIVE; its exact D1 cause remains unverified.
- Full `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm i18n:check`, `pnpm test:v1-upgrade`, onboarding/credit migration tests, and Connector Node tests pass. Gateway Python tests remain NOT_TESTED because dependency installation stalled.
- Playwright visually loaded the main login screen, but `/api/v1/auth/me` returned 500 because the API was not running; authenticated browser role flows remain unverified.

## In progress

- Complete per-feature merge matrix and P2S capability map.
- Design a replay-safe compatibility bridge and account conversion after the fixture identifies all conflicts.
- Evaluate safe local slicing command transport; current static bootstrap header is insufficient for user authorization.

## Not done

- No production bridge migration, account conversion, browser login, full suite, local slicer verification, or real-device test.
- No remote D1 write or Worker switch in this task. Draft PR is open; the populated legacy `0012` FK failure blocks migration work until a supported table-rebuild strategy is tested in local D1. Migration ledger/recovery, authenticated browser roles, account conversion, and local slicing remain incomplete.

## Next actions

1. Design a forward-only rebuild path that preserves rows and all child references of `models`; do not change historical migrations.
2. Reproduce that path with populated Wrangler local D1 and prove foreign-key integrity before broader replay.
3. Inventory remaining migration conflicts, locale preservation, migration ledger, and interruption recovery.
4. Finish account conversion policy and capability matrix, then run full regression/browser/scope checks.
5. Update Draft PR #15 and the deployment runbook; stop before online data migration or production cutover.
