# Test Report

Status as of 2026-11-27.

| Check | Result | Evidence / limit |
|---|---|---|
| Latest main typecheck | PASS | `pnpm typecheck` in an isolated worktree; temporary Worker PBKDF2 cap patch was used. |
| Latest main web build | PASS | `pnpm build` in the same isolated worktree. |
| Remote health | PASS | Read-only `/api/v1/health` returned `env=staging`. |
| Remote schema/ledger read | PASS | Rechecked staging read-only with explicit account selection; ledger has the twelve legacy entries, role CHECK excludes TECH, Wrangler reports `changed_db=false` and `rows_written=0`. |
| Main Worker cutover | NOT_TESTED / ROLLED_BACK | Brief attempted deployment was rolled back to version `f78cdce8-d133-4f8c-9428-e948b962baa5` after schema incompatibility. |
| TECH account migration | FAIL (expected guard) | D1 rejected the unified role because current CHECK excludes TECH; no row was created. |
| Legacy TECH password verifier compatibility | PASS | A synthetic PBKDF2-SHA256/Base64 legacy-format hash verifies through main's unified password verifier; wrong-password check fails. No real credential or plaintext is used. |
| Full automated suite | PASS | `pnpm test`: 1 shared test file / 9 tests and 21 API test files / 75 tests; web package reports no unit-test suite. |
| Migration compatibility | PARTIAL | Ordinary main 0012 fails with populated model references; a guarded full-chain replay now passes on temporary Wrangler local D1, but the generated test wrapper is not a production bridge and does not reconcile the exact remote ledger. |
| Browser login / role routing | PARTIAL | Playwright used an isolated local Wrangler D1 with a synthetic TECH fixture; unified login returned 200, routed to `/a`, and the same session loaded `/tech/printers` with main TECH navigation and printer/Gateway APIs returning 200. The fixture and local state were removed afterward. Teacher/admin credential flows, cross-store browser denial, account mutations, and device commands remain untested. |
| TECH admin operation parity | PASS (isolated API integration) | `scripts/test-v2-course-flow.sh` confirms TECH creates ADMIN, TEACHER, and STUDENT accounts, performs same-store admin operations, is denied cross-store profile access, retains TECH orders, and ordinary ADMIN is denied on TECH-only orders. |
| TECH account authentication guidance | PASS (build/source review) | Removed outdated phone-authenticator setup language from the unified TECH account page; it now accurately describes unified password login and first-login password change. No separate verifier or second factor is present in the active auth flow. |
| Obsolete password-reset prompt | PASS (source, browser, build, i18n) | With local Vite, Wrangler Worker, and temporary local D1 running, Playwright loaded the unified login page, showed the remaining role guidance, found no reset prompt, and observed `/api/v1/auth/me` return 200. `pnpm i18n:check`, `pnpm typecheck`, and `pnpm build` pass. The first frontend-only check returned 500 because API was absent; it was repeated successfully with the local API running. |
| P2S hardware | NOT_TESTED | No real device commands were run. |

## Integration branch checks

| Check | Result | Evidence / limit |
|---|---|---|
| API tests | PASS | `pnpm test`: 21 API files, 75 tests passed, including parser and legacy password verifier regression tests. |
| Typecheck | PASS | `pnpm typecheck` passed for shared, web and API workspaces. |
| Web build | PASS | `pnpm build` completed; Vite emitted the main SPA bundle. |
| V2 course / TECH integration | PASS | `bash scripts/test-v2-course-flow.sh` completed the isolated D1 and two-Worker flow; TECH account creation and role boundaries passed. |
| i18n | PASS | `pnpm i18n:check`: zh-CN/en-US keys and placeholders match across six namespaces. |
| V1.2 upgrade | PASS | `pnpm test:v1-upgrade` preserved synthetic V1.2 facts and foreign keys; no fabricated course history. |
| Onboarding migration | PASS | `python3 scripts/test-onboarding-migration.py` preserves v1 completion and accepts REVIEWED. |
| Credit policy migration | PASS | `python3 scripts/test-credit-policy-migration.py` freezes historical policy and preserves outcomes. |
| Legacy schema reconstruction | PASS | `pnpm test:legacy-tech-upgrade` replays 12 pinned old migration fixtures into in-memory SQLite with synthetic rows. |
| Populated legacy main 0012 without adaptation | FAIL (expected blocker reproduced) | With FK enforcement on, a synthetic legacy order referencing `models` causes `FOREIGN KEY constraint failed` during the `models` table rebuild/commit. |
| Ordinary legacy to main replay | FAIL (expected and contained) | Main 0016 conflicts on duplicate `printers.gateway_id`; main 0015 drops the existing `preferred_locale` value. |
| Guarded SQLite schema comparison | PASS (limited) | A test-only allowlist skips equivalent duplicate DDL, preserves locale, applies main 0016–0042, and compares schema with a fresh main database. Connection-level FK enforcement is disabled for this simulation; it does not resolve populated 0012 and is not D1 migration evidence. |
| Guarded Wrangler local D1 replay | PASS (isolated) | `scripts/test-legacy-tech-d1-bridge.py` replays guarded main 0012–0042 against the pinned legacy lineage and populated synthetic business/device rows; locale and favorites are preserved, ADMIN/TEACHER sessions remain active while the main migration revokes the STUDENT session, `pragma_foreign_key_check` is empty, and the D1 migration table has 45 entries. |
| Staging schema/ledger fingerprint | PASS (read-only) | 61 app schema SQL definitions exactly match the pinned legacy fixture; 12 legacy ledger names match; Wrangler reports zero rows written. Fingerprint `5697f64243a141fa77e19fa25decf2d9e5ce57026df2492e82b6d2dfc2b4eeb1`. |
| Bridge bundle generator | PASS | `scripts/prepare-legacy-tech-bridge.py` emits a manifest and 44 migration files only after exact schema/ledger validation; local test rejects both altered schema and altered ledger without creating output. |
| Local D1 failure/retry | PASS (isolated) | Intentionally failing migration left no table or ledger row; corrected retry committed once and advanced the ledger from 45 to 46. This tests migration-file atomicity on temporary Wrangler local D1, not interruption by process loss or production recovery. |
| Production D1 bridge and backup recovery | NOT_TESTED | No protected copy of the exact target was restored; no remote write, production ledger reconciliation, Worker switch, or full backup restore rehearsal occurred. |
| Unified TECH account conversion | PASS (synthetic local SQLite only) | `pnpm test:legacy-tech-account-migration` exercises read-only planning, explicit same-store approval, main-login collision preservation, disabled status, password-hash carry with forced reset, no session transfer, legacy-row retention, immutable/redacted audit, rollback, and idempotency. No real approval mapping or account was supplied; production conversion remains NOT_TESTED. |
| Legacy account migration tool | PASS (synthetic local SQLite) | `pnpm test:legacy-tech-account-migration` replays the complete current main migration chain plus pinned legacy TECH tables; default dry-run has no writes and local apply is transactionally guarded. No remote or real-account write. |
| Legacy password verification in local Worker runtime | PASS | `pnpm test:legacy-tech-password-worker` imports current main `crypto.ts` into temporary Wrangler `workerd`; synthetic 210,000-iteration PBKDF2 correct/wrong password checks return true/false. This does not establish production Worker runtime or account conversion. |
| Gateway Python suite | PASS | `PYTHONPATH=gateway uv run --python 3.11 --with-requirements gateway/requirements.txt pytest -q gateway/tests`: 38 passed. Dependencies ran in uv's isolated environment. |
| Connector Node tests | PASS | `node --test tools/p2s-connection/telemetry.test.mjs tools/p2s-connection/slicer.test.mjs`: 11 passed; separate `pnpm --dir tools/p2s-connection check` passed. |
| Bambu Studio CLI synthetic STL slicing | PASS | Installed signed Bambu Studio CLI, P2S 0.4 mm / Generic PLA; main bounded parser confirmed SLICED, P2S, one plate and 627 seconds. Output 61,972 bytes; hash recorded in `DEVICE-INTEGRATION.md`. No device command. |
| Bambu Studio CLI synthetic 3MF slicing | PASS | Sliced the CLI-produced 3MF as an input; main bounded parser confirmed SLICED, P2S, one plate and 628 seconds. Output 61,967 bytes; hash recorded in `DEVICE-INTEGRATION.md`. ZIP traversal/expansion checks passed in unit tests. No device command. |
| Signed local slice job lifecycle | NOT_TESTED | No API/TECH job creation, signed Gateway command, store-authorized R2 source/output path, or browser acceptance has been implemented yet. |
