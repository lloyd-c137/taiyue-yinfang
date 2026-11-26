# Test Report

Status as of 2026-11-26.

| Check | Result | Evidence / limit |
|---|---|---|
| Latest main typecheck | PASS | `pnpm typecheck` in an isolated worktree; temporary Worker PBKDF2 cap patch was used. |
| Latest main web build | PASS | `pnpm build` in the same isolated worktree. |
| Remote health | PASS | Read-only `/api/v1/health` returned `env=staging`. |
| Remote schema/ledger read | PASS | Read-only `sqlite_master` and `d1_migrations` queries. |
| Main Worker cutover | NOT_TESTED / ROLLED_BACK | Brief attempted deployment was rolled back to version `f78cdce8-d133-4f8c-9428-e948b962baa5` after schema incompatibility. |
| TECH account migration | FAIL (expected guard) | D1 rejected the unified role because current CHECK excludes TECH; no row was created. |
| Full automated suite | PASS | `pnpm test`: 1 shared test file / 9 tests and 20 API test files / 74 tests; web package reports no unit-test suite. |
| Migration compatibility | FAIL (expected blocker reproduced) | See isolated legacy fixture below; compatibility bridge is not implemented. |
| Browser login / role routing | PARTIAL | Playwright loaded the real main login page and verified Chinese teacher/admin login and student no-login messaging. `/api/v1/auth/me` returned HTTP 500 because no API Worker was running; credential submission, authenticated TECH routing, and account flows were not tested. |
| P2S hardware | NOT_TESTED | No real device commands were run. |

## Integration branch checks

| Check | Result | Evidence / limit |
|---|---|---|
| API tests | PASS | `pnpm test`: 20 API files, 74 tests passed, including the new parser regression tests. |
| Typecheck | PASS | `pnpm typecheck` passed for shared, web and API workspaces. |
| Web build | PASS | `pnpm build` completed; Vite emitted the main SPA bundle. |
| i18n | PASS | `pnpm i18n:check`: zh-CN/en-US keys and placeholders match across six namespaces. |
| V1.2 upgrade | PASS | `pnpm test:v1-upgrade` preserved synthetic V1.2 facts and foreign keys; no fabricated course history. |
| Onboarding migration | PASS | `python3 scripts/test-onboarding-migration.py` preserves v1 completion and accepts REVIEWED. |
| Credit policy migration | PASS | `python3 scripts/test-credit-policy-migration.py` freezes historical policy and preserves outcomes. |
| Legacy schema reconstruction | PASS | `pnpm test:legacy-tech-upgrade` replays 12 pinned old migration fixtures into in-memory SQLite with synthetic rows. |
| Ordinary legacy to main replay | FAIL (expected and contained) | Main 0016 conflicts on duplicate `printers.gateway_id`; main 0015 drops the existing `preferred_locale` value. |
| Guarded isolated schema replay | PASS | Test-only allowlist skips verified duplicate DDL, preserves locale, applies main 0016–0041, and matches shared columns, CHECKs, FKs, unique constraints, and indexes to a fresh main database. No shared database was changed. |
| Production D1 bridge and migration ledger | NOT_TESTED | The test harness does not execute against D1 or reconcile Cloudflare `d1_migrations`; interruption/recovery path still needs implementation and rehearsal. |
| Unified TECH account conversion | NOT_TESTED | Test confirms no implicit promotion; explicit identity/store authorization mapping remains unspecified. |
| Gateway Python suite | NOT_TESTED | System Python 3.9 lacks pytest; dependency installation in a temporary Python 3.11 venv stalled and was stopped. No repo files were changed by the install attempt. |
| Connector Node tests | PASS | `node --test tools/p2s-connection/telemetry.test.mjs`: 4 passed. |
