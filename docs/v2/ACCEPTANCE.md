# V2.0 Acceptance

Statuses: **IMPLEMENTED** = code exists; **PASS** = the named verification passed; **FAIL** = verification found a defect; **NOT_TESTED** = no evidence yet; **BLOCKED** = external prerequisite prevents execution.

## Initial baseline (2026-11-24)

| Check | Status | Evidence |
|---|---|---|
| Current remote main | PASS | fetched `origin/main` at `0f0f2a8`; PR #10 is merged |
| PR #5 | IMPLEMENTED / INTEGRATION IN PROGRESS | open, mergeable state CONFLICTING; head `a5732fe`; merged in local V2 worktree with 4 conflicts resolved, pending full review/commit |
| PR #2 | NOT_INTEGRATED | open; separate duplicated Worker product, no integration selected |
| Local TypeScript typecheck | PASS | `pnpm typecheck` after PR #5 merge |
| Shared/API unit tests | PASS | `pnpm test`: 7 shared + 2 P2S 3MF tests |
| Web build | PASS | `pnpm build` |
| i18n catalog consistency | PASS | `node scripts/check-i18n.mjs` |
| Python gateway tests | BLOCKED | Python environment lacks pytest; rerun via isolated `uv` environment |
| Fresh all-migrations D1 test | NOT_TESTED | next phase-0 check |
| Browser role/permission and responsive acceptance | NOT_TESTED | no V2 workflow yet |
| Production deployment / physical printer | NOT_TESTED | intentionally outside current authorization |

## Required business scenarios

See source request scenarios A–N in the initiating V2 goal. Minimum critical invariants: unique student/session attendance; no future session marked absent; atomic package credit consumption; duplicate retries do not duplicate attendance, points, ledger entries, redemption, or device commands; all corrections are auditable; teacher cannot cross class or read finance/profile/export; TECH_OWNER cannot read business profiles; local simulated printer is never reported as physical acceptance.

## Browser matrix

Check 390×844, 768×1024, 1024×768, 1280×800, 1440×900. Record role/account fixture, route, action, expected result, screenshot location, and status. Separate visual evidence from API/database invariants and human acceptance.
