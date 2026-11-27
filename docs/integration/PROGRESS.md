# Progress

Last updated: 2026-11-27.

## Goal

Consolidate legacy Tech Console capabilities into latest `origin/main` without losing user work or performing an unapproved online migration/cutover.

## Git

- Branch: `integration/unified-platform`, based on fetched `origin/main` `042ea912da5eea53c000559263a12d3b9a04a5fe`.
- Current commit: HEAD of `integration/unified-platform`, pushed to PR #15 (resolve the exact hash with `git rev-parse HEAD`). Core slicing implementation commit: `7f9fa81`.
- Draft PR: [#15](https://github.com/lloyd-c137/taiyue-yinfang/pull/15), open against `main`.
- PR #15 remains Draft; the integration branch now includes the signed local slicing lifecycle, migration 0043, TECH landing route, multi-Gateway dispatch correction, bounded 24 MiB output, minimal slice metadata retention, and an isolated full Connector-to-Worker end-to-end test.
- PR #15 remains open and Draft; GitHub reports the branch mergeable against `main` as of this update.
- GitHub reports no check-runs for the current PR head; all listed validation was run locally in isolated fixtures.
- Worktree: `/private/tmp/taiyue-integration`.
- Original dirty worktree, `taiyue-v2` artifact worktree, and model-hub worktree preserved.

## Completed

- Fetched latest refs and confirmed branch divergence: main ahead 251, legacy ahead 1, merge base `a5732fe5351f2706e80a380a54395129348e8e9b`.
- Re-fetched origin on 2026-11-27: divergence remains 251/1; enumerated all 35 committed legacy-only paths and confirmed each has a matrix classification. Legacy worktree remains untouched.
- Created isolated integration branch and initial audit documents.
- Confirmed old independent TECH_OWNER source and new unified TECH source paths.
- Read-only audit confirmed staging D1 migration-lineage and TECH role CHECK mismatch.
- Previous temporary Worker update was rolled back; current health is staging and no new unified TECH user was created.
- Added bounded project-settings printer identity fallback in main 3MF parser and regression coverage; API suite (75 tests) and API typecheck pass.
- Added `scripts/prepare-legacy-tech-bridge.py`, which requires an exact schema fingerprint and 12-entry legacy ledger before generating a review-only bundle and manifest; it refuses schema/ledger drift and never connects to D1.
- Added `scripts/test-legacy-tech-upgrade.py` and `scripts/test-legacy-tech-d1-bridge.py` under `pnpm test:legacy-tech-upgrade`. The first reconstructs pinned legacy migrations, confirms the unmodified main `0012` FK failure, and performs an explicitly FK-disabled schema comparison. The second exports only local D1 schema/ledger, uses the bridge generator, applies its guarded full main 0012–0043 chain, and preserves synthetic order/event/issue/favorite, wallet/ledger, TECH_OWNER/session, Gateway/printer, command/log rows, TECH role CHECK, 46 ledger rows, and zero-FK-error invariants. It also verifies schema/ledger drift rejection and failed-file rollback/retry behavior.
- Repeated read-only staging audit with explicitly selected Cloudflare account; all 61 app schema SQL objects match the pinned legacy fixture exactly, the ledger has the twelve expected names, and Wrangler reports `changed_db=false`, `rows_written=0`. Fingerprint: `5697f64243a141fa77e19fa25decf2d9e5ce57026df2492e82b6d2dfc2b4eeb1`.
- Confirmed the pinned legacy and main password derivation use the same PBKDF2-SHA256/Base64 fields; added a synthetic verifier regression. Added migration `0042_legacy_tech_account_mappings.sql` and local-only `scripts/migrate-legacy-tech-accounts.py`: dry-run by default; apply requires explicit same-store ADMIN/TECH approval; main-login collisions preserve the main account; migrated users must change password; legacy sessions are not copied; legacy rows remain. `pnpm test:legacy-tech-account-migration` covers synthetic active, disabled and collision cases. No real account has been converted; no owner-to-store approval mapping was supplied.
- Full `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm i18n:check`, `pnpm test:v1-upgrade`, onboarding/credit migration tests, Connector Node tests, and Gateway Python tests (38) pass. The extended `pnpm test:legacy-tech-upgrade` also passes SQLite schema comparison, generated-bundle preflight, populated Wrangler local D1 full-chain replay, and failed-migration retry.
- Playwright verified the real local unified login with a synthetic TECH fixture and redirect to the unified `/tech` workspace. `/tech/slicing` and `/api/v1/tech/slicing/context` returned 200, desktop and 390×844 screenshots were saved, and no browser errors were observed. Teacher/admin browser flows and cross-store browser denial remain unverified. The browser fixture had no Gateway; the separate authenticated local Connector-to-Worker job flow now passes.
- Re-audited the TECH role contract: `roleCanAccess` deliberately grants TECH every ADMIN-protected route while denying teacher-only and TECH-only routes to other roles. `scripts/test-v2-course-flow.sh` passed its isolated end-to-end suite, including TECH creating ADMIN/TEACHER/STUDENT users, same-store admin operations, cross-store profile denial, TECH order access, and ordinary ADMIN denial on TECH-only orders. Removed stale phone-authenticator setup text from the main TECH account page; the active auth migration has removed that flow.
- Adapted local Bambu Studio slicing into a standalone Node Connector module, without restoring the browser-callable legacy `/slice` endpoint. Read installed P2S profiles and exercised the installed Bambu Studio CLI. After an unsliced export was rejected by the main parser, added the required `--slice 0` flag. Actual synthetic STL and 3MF CLI runs now both pass main `inspectSliced3MF`, identify P2S/0.4 mm, and report one plate. Added bounded source ZIP preflight, private temp isolation, 90 MiB source / 24 MiB output limits, argv-only invocation, single-job concurrency, timeout, output ZIP checks, and SHA-256. Eight focused slicer adapter tests pass. Nonzero CLI exit errors now use the API-allowlisted `SLICER_EXECUTION_FAILED` code, with a regression test; the end-to-end failure/retry proved FAILED jobs are not downloadable and a subsequent retry can complete.
- Re-tested legacy PBKDF2 compatibility in local Wrangler `workerd`, using the current main `crypto.ts` verifier and synthetic 210,000-iteration credentials: correct password accepted, wrong password rejected. The Node-only test is no longer the sole runtime evidence; production account verification remains NOT_TESTED.
- Added `pnpm test:tech-local-slicing-e2e`: temporary Wrangler D1/Worker, synthetic TECH and ADMIN, real Node Connector, signed Gateway job, installed Bambu Studio P2S profile, R2 upload, Worker verification and same-store TECH download all pass. No printer was configured or commanded.
- Re-ran the current branch API suite (25 files / 86 tests), shared suite (9 tests), typecheck, build, i18n check, legacy D1 bridge, V1.2 upgrade, account-conversion, local Worker password verifier, Connector tests/check (12), and Gateway suite (38); all pass after the stable slice error-code fix.
- After adding the local account-conversion milestone, reran `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm i18n:check`, `pnpm test:v1-upgrade`, `pnpm test:legacy-tech-account-migration`, `pnpm test:legacy-tech-password-worker`, `pnpm test:legacy-tech-upgrade`, Connector tests/check (12 tests), and Gateway tests (38); all passed.
- Re-ran `bash scripts/test-v2-course-flow.sh` on the integration head; store isolation, unified TECH admin operations and account creation, schedule/credit/event atomicity, course consumption, redemption, exports, profiles, Gateway file scope, and encrypted profile storage all passed against temporary local D1 and Workers.
- Re-audited the original dirty workspace and selectively adapted its obsolete password-reset copy removal to the unified login page. Removed the dead locale keys; `pnpm i18n:check`, `pnpm typecheck`, `pnpm build`, and a source scan for the old prompts pass.
- Browser-verified the unified login page with Playwright against local Vite + Wrangler + temporary D1; the role guidance remains, reset prompt is absent, and `/api/v1/auth/me` returns 200. Temporary servers, D1, and browser artifacts were cleaned.
- Implemented the signed local slicing job lifecycle on unified TECH: capability/profile normalization, model and Gateway store checks, job migration, HMAC command dispatch, exact source/output object authorization, streamed upload bounds, hash validation, bounded main-parser verification, timeout-to-UNKNOWN without replay, TECH UI, and same-store download. Added API tests for capability allowlisting, source/output scope, idempotent late results, malformed output cleanup, and successful P2S result verification.
- Added `0043_tech_local_slicing_jobs.sql` to guarded legacy D1 replay. `pnpm test:legacy-tech-upgrade` passes with the exact fixture, 46 migration ledger rows, both Gateway capability columns, `model_slice_jobs`, and zero FK violations.
- Browser-verified synthetic TECH login routing to `/tech`, direct `/tech/slicing` rendering, and local API `context` response 200. Screenshots: `output/playwright/tech-local-slicing-desktop.png`, `output/playwright/tech-local-slicing-mobile.png`, and `output/playwright/tech-slicing-failure-message.png`. The last screenshot confirms the FAILED job displays localized recovery guidance instead of an internal code; this isolated browser run had zero console errors/warnings. Separately, `pnpm test:tech-local-slicing-e2e` passed the real Node Connector → Worker → R2 → TECH download path including controlled CLI failure and retry; no printer was connected or commanded.
- Final refinement routes each slice command to its bound Gateway when a store has multiple connected Gateways, while stale-result timeout cleanup works when only another Gateway is online. Gateway connect/disconnect now invalidates slicing context. Completed slice metadata excludes embedded preview images and object names; regression test verifies preview data is not persisted.
- Reduced slice artifact output to 24 MiB and serialized slice uploads per Worker isolate: the existing output verifier buffers the artifact for SHA-256 and bounded 3MF parsing, and Workers have a 128 MiB per-isolate memory limit. Source models remain separately capped at 90 MiB and are streamed through the API to the Connector.
- Latest checks after that refinement: API 25 files / 86 tests, `pnpm typecheck`, `pnpm build`, `pnpm i18n:check`, `pnpm test:legacy-tech-upgrade`, `pnpm test:v1-upgrade`, `pnpm test:legacy-tech-account-migration`, and `pnpm test:legacy-tech-password-worker` pass.

## In progress

- Merge matrix covers all 35 committed legacy-only paths; remaining legacy console UI/API parity review is ongoing.
- The focused parity audit confirms that unified `/tech/printers` currently exposes the shared printer summary/basic controls only. Legacy diagnostics, FTPS file operations, supervised trial and native device controls have Connector/StoreHub protocol handling but lack unified authenticated API routes and UI; see `DEVICE-INTEGRATION.md`. Do not claim those capabilities as integrated until user-operable and store-scoped.
- Package the test-only schema bridge into a reviewable target-specific migration bundle after exact backup rehearsal and ledger reconciliation.
- Review the local account-conversion tool against a protected database copy once explicit owner/store approvals are available.
- Direct service tests now cover 12-minute stale-job expiry semantics and late events after DONE/UNKNOWN. Extend the isolated integration fixture to trigger those Durable Object timeout/late-result paths; controlled slicer failure, FAILED/no-download, and successful retry already pass.

## Not done

- No production bridge migration, real account conversion, cross-store browser denial, a real-clock Durable Object timeout/late-result run, or real-device test. The local account converter and migration are synthetic-tested; production account writes remain unauthorized. The full synthetic Connector-to-Worker slicing software path passes, but does not establish physical print quality.
- No remote D1 write or Worker switch in this task. Draft PR is open; production-target schema fingerprinting, migration-ledger reconciliation, and interruption recovery remain incomplete even though the guarded local D1 full-chain fixture passes. Full authenticated browser role coverage, real account conversion, and end-to-end Durable Object timeout/late-result variants remain incomplete.

## Next actions

1. Review the generated bundle against the exact staging schema snapshot and migration lineage; restore a protected D1 backup into an isolated rehearsal database.
2. Verify the bridge's complete ledger map, recovery after failed application, and Worker compatibility on that restored target.
3. Obtain explicit owner/store approval mappings, then rehearse the local account converter against a protected database copy and complete authenticated browser/scope checks.
4. Extend the passing Worker/Connector fixture with a controllable Durable Object clock or safe test hook for timeout/late-result behavior; unit-level failure, UNKNOWN transition, late-result suppression, and CLI retry are covered.
5. Update Draft PR #15 and the deployment runbook; stop before online data migration or production cutover.
