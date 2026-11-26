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
| Migration compatibility | FAIL (expected blocker reproduced) | Populated legacy `print_tasks` FK prevents main 0012 `models` rebuild with SQLite FK enforcement enabled; no compatibility bridge is implemented. |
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
| Populated legacy main 0012 | FAIL (expected blocker reproduced) | With FK enforcement on, a synthetic legacy order referencing `models` causes `FOREIGN KEY constraint failed` during the `models` table rebuild/commit. Final `foreign_key_check` is empty, indicating a deferred-FK counter issue; this needs confirmation and a supported solution in Cloudflare local D1. |
| Ordinary legacy to main replay | FAIL (expected and contained) | Main 0016 conflicts on duplicate `printers.gateway_id`; main 0015 drops the existing `preferred_locale` value. |
| Guarded SQLite schema comparison | PASS (limited) | A test-only allowlist skips equivalent duplicate DDL, preserves locale, applies main 0016–0041, and compares schema with a fresh main database. Connection-level FK enforcement is disabled for this simulation; it does not resolve populated 0012 and is not D1 migration evidence. |
| Wrangler local D1 replay | FAIL / INCONCLUSIVE | Populated isolated D1 migration attempt failed at main 0012 with Wrangler generic `internal error`. It provides no actionable underlying error; no remote D1 was written. |
| Production D1 bridge and migration ledger | NOT_TESTED | No D1-compatible bridge, ledger reconciliation, interruption recovery, or exact-target backup rehearsal exists. |
| Unified TECH account conversion | NOT_TESTED | Test confirms no implicit promotion; explicit identity/store authorization mapping remains unspecified. |
| Gateway Python suite | NOT_TESTED | System Python 3.9 lacks pytest; dependency installation in a temporary Python 3.11 venv stalled and was stopped. No repo files were changed by the install attempt. |
| Connector Node tests | PASS | `node --test tools/p2s-connection/telemetry.test.mjs`: 4 passed. |
